//! Measures recognition on songs that were split before any tuning.
//!
//! Known songs are in the index. Unknown songs are not, and the right answer
//! for them is "I don't know this one".

use crate::audio;
use crate::damage::{self, Rng};
use notewitness_engine::{change_speed, checks, evidence, find_peaks, is_sure, Index, Outcome, Peak, Search, RATE, SPEEDS};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::ExitCode;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Instant;

/// Leaves most of the machine free.
const WORKERS: usize = 3;

#[derive(Deserialize)]
struct Entry {
    title: String,
    sha1: String,
    role: String,
    split: String,
}

struct Recording {
    entry: usize,
    known: Option<u32>,
    samples: Vec<f32>,
    peaks: Vec<Peak>,
}

#[derive(Clone, Serialize)]
struct Test {
    group: &'static str,
    name: String,
    seconds: f32,
    noise: &'static str,
    db: Option<f32>,
    damage: &'static str,
    speed: f32,
}

#[derive(Serialize)]
struct Row {
    #[serde(flatten)]
    test: Test,
    known: usize,
    correct: usize,
    wrong: usize,
    unknown: usize,
    false_names: usize,
    median_ms: f32,
    /// Seconds of sound a listener needed when it was right.
    median_wait: f32,
    /// Unknown songs that were given a name: the song, the name, how often.
    mistaken: Vec<(String, String, usize)>,
    /// For each clip: is it a known song, was the right one in first
    /// place, the evidence, the speed, the entry it was cut from and the
    /// index number of the song in first place. Used to set the rule.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    detail: Vec<(bool, bool, f32, f32, usize, Option<u32>, [f32; 6])>,
}

fn tests() -> Vec<Test> {
    let t = |group, name: String, seconds, noise, db, damage, speed| Test { group, name, seconds, noise, db, damage, speed };
    let mut all = Vec::new();
    for s in [2.0, 3.0, 5.0, 8.0, 12.0] {
        for db in [None, Some(10.0), Some(5.0), Some(0.0), Some(-5.0)] {
            let noise = if db.is_some() { "steady" } else { "none" };
            all.push(t(if db.is_some() { "length" } else { "clean" }, format!("{s} s"), s, noise, db, "none", 1.0));
        }
    }
    for noise in ["babble", "music"] {
        for db in [10.0, 5.0, 0.0, -5.0] {
            all.push(t("noise", noise.into(), 5.0, noise, Some(db), "none", 1.0));
        }
    }
    for d in ["speaker", "room", "clipped", "all"] {
        all.push(t("damage", d.into(), 5.0, "steady", Some(5.0), d, 1.0));
    }
    for speed in [0.95, 0.97, 0.98, 0.99, 1.01, 1.02, 1.03, 1.05] {
        all.push(t("speed", format!("{:+.0}%", (speed - 1.0) * 100.0), 8.0, "steady", Some(5.0), "none", speed));
    }
    for (noise, db) in [("steady", 5.0), ("steady", 0.0), ("babble", 5.0), ("babble", 0.0)] {
        all.push(t("live", noise.into(), 12.0, noise, Some(db), "all", 1.0));
    }
    all.push(t("live", "played +2%".into(), 12.0, "steady", Some(5.0), "none", 1.02));
    all
}

pub fn run(songs: &str, folder: &str, report: &str, split: &str, only: &str) -> Result<ExitCode, String> {
    if split != "tune" && split != "final" {
        return Err("the split is tune or final".into());
    }
    let text = std::fs::read_to_string(songs).map_err(|e| format!("{songs}: {e}"))?;
    let entries: Vec<Entry> = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let started = Instant::now();
    let loaded = parallel(entries.len(), |i| -> Result<Option<(Vec<f32>, Vec<Peak>)>, String> {
        let e = &entries[i];
        // Every known song is in the index. Only this split is played.
        if e.role != "known" && e.split != split {
            return Ok(None);
        }
        let samples = audio::read_once(&Path::new(folder).join(format!("{}.mp3", e.sha1)))?;
        let peaks = find_peaks(&samples);
        Ok(Some((samples, peaks)))
    });
    let mut index = Index::new();
    let mut recordings = Vec::new();
    for (entry, (e, l)) in entries.iter().zip(loaded).enumerate() {
        let Some((samples, peaks)) = l? else { continue };
        let known = (e.role == "known").then(|| index.add(peaks.clone()));
        if e.split == split {
            recordings.push(Recording { entry, known, samples, peaks });
        }
    }
    index.build();
    let names: Vec<String> = entries.iter().filter(|e| e.role == "known").map(|e| e.title.clone()).collect();
    let size: usize = recordings.iter().filter(|r| r.known.is_some()).map(|r| r.peaks.len()).sum();
    println!("{} recordings read in {:.0} s, {} hashes, about {} peaks a song", recordings.len(), started.elapsed().as_secs_f32(), index.hash_count(), size / recordings.iter().filter(|r| r.known.is_some()).count().max(1));

    let (known, unknown): (Vec<_>, Vec<_>) = recordings.iter().partition(|r| r.known.is_some());
    // Tuning runs are short, the final one is not.
    let per_test = if split == "tune" { 40 } else { CLIPS };
    let mut rows = Vec::new();
    println!("{:<8} {:<8} {:>5} {:<7} {:>5} {:>8} {:>6} {:>7} {:>6} {:>5}", "group", "test", "sec", "noise", "dB", "correct", "wrong", "false", "ms", "wait");
    for (n, test) in tests().into_iter().enumerate() {
        if !only.is_empty() && !only.split(',').any(|g| g == test.group) {
            continue;
        }
        let results = parallel(per_test * 2, |i| {
            let is_known = i < per_test;
            let pool = if is_known { &known } else { &unknown };
            let mut r = Rng::new((n * 10_000 + i) as u64 + 1);
            let song = pool[i % pool.len()];
            let clip = make_clip(song, &unknown, &test, &mut r);
            let from = Instant::now();
            let (out, after) = if test.group == "live" { listen(&index, &clip) } else { (index.search_built(&clip, &SPEEDS, is_sure), test.seconds) };
            (song.known, song.entry, out, from.elapsed().as_secs_f32() * 1000.0, after)
        });
        let mut row = Row { test, known: per_test, correct: 0, wrong: 0, unknown: per_test, false_names: 0, median_ms: 0.0, median_wait: 0.0, mistaken: vec![], detail: vec![] };
        let mut times = Vec::new();
        let mut waits = Vec::new();
        for (truth, entry, s, ms, after) in results {
            times.push(ms);
            let first = s.best.as_ref().map(|m| m.song);
            let named = (s.outcome == Outcome::Found).then_some(first).flatten();
            match (truth, named) {
                (Some(t), Some(g)) if t == g => {
                    row.correct += 1;
                    waits.push(after);
                }
                (Some(_), Some(_)) => row.wrong += 1,
                (None, Some(g)) => {
                    row.false_names += 1;
                    let pair = (entries[entry].title.clone(), names[g as usize].clone());
                    match row.mistaken.iter_mut().find(|m| (&m.0, &m.1) == (&pair.0, &pair.1)) {
                        Some(m) => m.2 += 1,
                        None => row.mistaken.push((pair.0, pair.1, 1)),
                    }
                }
                _ => {}
            }
            if split == "tune" {
                let speed = s.best.as_ref().map_or(1.0, |m| m.speed);
                let b = s.best.as_ref().map_or((0.0, 0.0, 0.0), |m| (m.score, m.votes as f32, m.shared.len() as f32));
                let c = s.second.as_ref().map_or((0.0, 0.0), |m| (m.score, m.votes as f32));
                let raw = [b.0, c.0, b.1, c.1, b.2, s.heard.len() as f32];
                row.detail.push((truth.is_some(), truth.is_some() && truth == first, evidence(&s), speed, entry, first, raw));
            }
        }
        times.sort_by(f32::total_cmp);
        row.median_ms = times[times.len() / 2];
        waits.sort_by(f32::total_cmp);
        row.median_wait = waits.get(waits.len() / 2).copied().unwrap_or(0.0);
        println!(
            "{:<8} {:<8} {:>5} {:<7} {:>5} {:>7.1}% {:>5.1}% {:>6.1}% {:>6.0} {:>5.1}",
            row.test.group, row.test.name, row.test.seconds, row.test.noise,
            row.test.db.map_or("-".into(), |d| d.to_string()),
            pct(row.correct, row.known), pct(row.wrong, row.known), pct(row.false_names, row.unknown), row.median_ms, row.median_wait
        );
        rows.push(row);
    }
    let out = serde_json::json!({ "split": split, "songs_in_index": entries.iter().filter(|e| e.role == "known").count(),
        "known_songs_played": known.len(), "unknown_songs_played": unknown.len(), "rows": rows });
    std::fs::write(report, serde_json::to_string(&out).unwrap()).map_err(|e| e.to_string())?;
    println!("done in {:.0} s", started.elapsed().as_secs_f32());
    Ok(ExitCode::SUCCESS)
}

/// Writes the clips of the five second tests as WAV files, for trying other
/// programs on the same sound. The name says which song each came from.
pub fn clips(songs: &str, folder: &str, out: &str) -> Result<ExitCode, String> {
    let text = std::fs::read_to_string(songs).map_err(|e| format!("{songs}: {e}"))?;
    let entries: Vec<Entry> = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let mut recordings = Vec::new();
    for (entry, e) in entries.iter().enumerate().filter(|(_, e)| e.split == "final") {
        let samples = audio::read_once(&Path::new(folder).join(format!("{}.mp3", e.sha1)))?;
        recordings.push(Recording { entry, known: (e.role == "known").then_some(0), samples, peaks: vec![] });
    }
    let (known, unknown): (Vec<_>, Vec<_>) = recordings.iter().partition(|r| r.known.is_some());
    std::fs::create_dir_all(out).map_err(|e| e.to_string())?;
    for (n, test) in tests().into_iter().enumerate() {
        if test.seconds != 5.0 || !matches!(test.group, "clean" | "length" | "noise") {
            continue;
        }
        for i in 0..2 * CLIPS {
            let pool = if i < CLIPS { &known } else { &unknown };
            let mut r = Rng::new((n * 10_000 + i) as u64 + 1);
            let song = pool[i % pool.len()];
            let clip = make_clip(song, &unknown, &test, &mut r);
            let truth = if i < CLIPS { entries[song.entry].sha1.as_str() } else { "none" };
            let db = test.db.map_or("clean".into(), |d| format!("{d}"));
            let name = format!("{}_{db}_{i:03}_{truth}.wav", test.noise);
            std::fs::write(Path::new(out).join(name), audio::wav(&clip)).map_err(|e| e.to_string())?;
        }
    }
    Ok(ExitCode::SUCCESS)
}

/// Clips of known songs in every test of the final run, and as many unknown.
const CLIPS: usize = 200;

/// Listens as the app does: checks again and again, stops at the first name.
fn listen(index: &Index, clip: &[f32]) -> (Search, f32) {
    let mut last = None;
    for (seconds, deep) in checks() {
        let heard = &clip[..clip.len().min((seconds * RATE as f32) as usize)];
        let s = index.search_built(heard, if deep { &SPEEDS } else { &[] }, is_sure);
        if s.outcome == Outcome::Found {
            return (s, seconds);
        }
        last = Some((s, seconds));
    }
    last.expect("there is at least one check")
}

fn make_clip(song: &Recording, others: &[&Recording], test: &Test, r: &mut Rng) -> Vec<f32> {
    let n = (test.seconds * RATE as f32) as usize;
    let mut x = cut(&song.samples, (n as f32 * test.speed) as usize + 64, r);
    x = change_speed(&x, test.speed as f64);
    x.truncate(n);
    if matches!(test.damage, "speaker" | "all") {
        damage::small_speaker(&mut x);
    }
    if matches!(test.damage, "room" | "all") {
        damage::room(&mut x, 0.5, r);
    }
    if let Some(db) = test.db {
        let noise = match test.noise {
            "babble" => damage::babble(x.len(), r),
            "music" => {
                let other = loop {
                    let o = others[r.below(others.len())];
                    if !std::ptr::eq(o, song) {
                        break o;
                    }
                };
                cut(&other.samples, x.len(), r)
            }
            _ => damage::steady(x.len(), r),
        };
        damage::mix(&mut x, &noise, db);
    }
    if matches!(test.damage, "clipped" | "all") {
        damage::clip(&mut x);
    }
    x
}

/// A random stretch that is not silent, as nobody asks for the name of silence.
fn cut(x: &[f32], n: usize, r: &mut Rng) -> Vec<f32> {
    let loud = |x: &[f32]| (x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32).sqrt();
    let whole = loud(x);
    let mut piece = &x[..n.min(x.len())];
    for _ in 0..20 {
        let from = r.below(x.len().saturating_sub(n).max(1));
        piece = &x[from..(from + n).min(x.len())];
        if loud(piece) > whole * 0.2 {
            break;
        }
    }
    piece.to_vec()
}

fn pct(n: usize, of: usize) -> f32 {
    100.0 * n as f32 / of.max(1) as f32
}

fn parallel<T: Send>(count: usize, work: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let next = AtomicUsize::new(0);
    let done = Mutex::new(Vec::with_capacity(count));
    std::thread::scope(|s| {
        for _ in 0..WORKERS {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= count {
                    break;
                }
                let v = work(i);
                done.lock().unwrap().push((i, v));
            });
        }
    });
    let mut done = done.into_inner().unwrap();
    done.sort_by_key(|d| d.0);
    done.into_iter().map(|d| d.1).collect()
}
