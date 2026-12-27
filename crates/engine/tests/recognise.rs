//! Whole searches on songs made up from a seed.

use notewitness_engine::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 40) as f32 / (1u64 << 24) as f32
    }
}

fn song(seed: u64, seconds: usize) -> Vec<f32> {
    let mut r = Rng(seed * 7919 + 17);
    for _ in 0..20 {
        r.next();
    }
    let rate = RATE as f32;
    let mut x = vec![0.0f32; seconds * RATE as usize];
    let beat = 0.2 + r.next() * 0.25;
    let mut t = 0.0;
    while t < seconds as f32 - 0.1 {
        for _ in 0..2 {
            let hz = 110.0 * 2f32.powf((r.next() * 40.0).floor() / 12.0);
            let from = (t * rate) as usize;
            for i in 0..((0.5 * rate) as usize).min(x.len() - from) {
                let s = i as f32 / rate;
                let w = 2.0 * std::f32::consts::PI * hz * s;
                x[from + i] += 0.12 * (-4.0 * s).exp() * (w.sin() + 0.6 * (2.0 * w).sin() + 0.4 * (3.0 * w).sin());
            }
        }
        t += beat;
    }
    x
}

fn library(count: u64) -> (Index, Vec<Vec<f32>>) {
    let songs: Vec<_> = (0..count).map(|i| song(i, 30)).collect();
    let mut index = Index::new();
    for s in &songs {
        index.add(find_peaks(s));
    }
    index.build();
    (index, songs)
}

#[test]
fn finds_the_song_and_the_second() {
    let (mut index, songs) = library(12);
    let mut noise = Rng(99);
    for (i, s) in songs.iter().enumerate() {
        let from = 3 * RATE as usize + i * 7_001;
        let clip: Vec<f32> = s[from..from + 5 * RATE as usize].iter().map(|v| v + (noise.next() - 0.5) * 0.15).collect();
        let found = index.search(&clip, &[], |_| true).best.unwrap();
        assert_eq!(found.song as usize, i);
        assert!(found.shared.iter().all(|p| found.heard.contains(p)));
        let second = frames_to_seconds(found.start as f32);
        assert!((second - from as f32 / RATE as f32).abs() < 0.05, "{second}");
    }
}

#[test]
fn a_known_song_scores_far_above_an_unknown_one() {
    let (index, songs) = library(12);
    let n = 5 * RATE as usize;
    let known = songs.iter().map(|s| index.search_once(&s[50_000..50_000 + n], 1.0).best.unwrap().score).fold(f32::MAX, f32::min);
    let unknown = (100..120).map(|i| index.search_once(&song(i, 5), 1.0).best.map_or(0.0, |m| m.score)).fold(0.0, f32::max);
    assert!(known > 2.0 * unknown, "known {known}, unknown {unknown}");
}

#[test]
fn finds_a_song_played_too_fast() {
    let (index, songs) = library(12);
    let fast = change_speed(&songs[4][60_000..130_000], 1.03);
    let right = index.search_once(&change_speed(&fast, 1.0 / 1.03), 1.03).best.unwrap();
    let wrong = index.search_once(&fast, 1.0).best.map_or(0.0, |m| m.score);
    assert_eq!(right.song, 4);
    assert!(right.score > 2.0 * wrong);
}

#[test]
fn a_removed_song_is_gone() {
    let (mut index, songs) = library(4);
    index.remove(2);
    let found = index.search(&songs[2][50_000..100_000], &[], |_| true);
    assert!(found.best.map_or(true, |m| m.song != 2));
}

#[test]
fn silence_is_too_quiet_and_an_empty_library_finds_nothing() {
    let (mut index, songs) = library(2);
    assert_eq!(index.search(&vec![0.0; 50_000], &[], |_| true).outcome, Outcome::TooQuiet);
    assert_eq!(index.search(&[], &[], |_| true).outcome, Outcome::TooQuiet);
    assert!(Index::new().search(&songs[0], &[], |s| s.best.is_some()).best.is_none());
}

#[test]
fn stored_peaks_come_back_the_same() {
    let mut peaks = find_peaks(&song(3, 20));
    peaks.push(Peak { frame: 9_000, bin: 511 });
    let bytes = encode_peaks(&peaks);
    assert_eq!(decode_peaks(&bytes).unwrap(), peaks);
    assert_eq!(decode_peaks(&bytes[..bytes.len() - 1]), Err(StoreError::CutShort));
}

#[test]
fn says_where_else_a_repeated_part_occurs() {
    let part = song(50, 8);
    let whole = [song(51, 10), part.clone(), song(52, 10), part.clone()].concat();
    let mut index = Index::new();
    index.add(find_peaks(&whole));
    index.add(find_peaks(&song(53, 30)));
    let m = index.search(&part[RATE as usize..6 * RATE as usize], &[], |_| true).best.unwrap();
    let mut places: Vec<f32> = m.repeats.iter().chain([&m.start]).map(|&f| frames_to_seconds(f as f32)).collect();
    places.sort_by(f32::total_cmp);
    assert_eq!(places.len(), 2, "{places:?}");
    assert!((places[0] - 11.0).abs() < 0.1 && (places[1] - 29.0).abs() < 0.1, "{places:?}");
}

/// `app/src/engine.test.ts` makes the same sound and expects the same number
/// from the engine in the browser's format.
#[test]
fn the_terminal_and_the_browser_agree() {
    let mut state = 1u32;
    let mut held = 0.0f32;
    let sound: Vec<f32> = (0..48_000 * 4)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            held = held * 0.75 + (state >> 16) as f32 / 65_536.0 * 0.25 - 0.125;
            held
        })
        .collect();
    let bytes = encode_peaks(&find_peaks(&resample(&sound, 48_000)));
    let sum = bytes.iter().fold(2_166_136_261u32, |h, &b| (h ^ b as u32).wrapping_mul(16_777_619));
    assert_eq!((bytes.len(), sum), (406, 336923891));
}
