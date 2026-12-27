//! Hashes, the index, and the decision.

use crate::peaks::{find_peaks, Peak, BINS, HOP};
use crate::resample::change_speed;

/// Each peak is paired with up to this many later ones.
const PAIRS: usize = 6;
/// Noise puts extra peaks between two that belong together, so a clip pairs
/// each peak with more.
const CLIP_PAIRS: usize = 9;
const NEAREST: u32 = 2;
const FARTHEST: u32 = 63;
const PITCH_SPAN: i32 = 127;
const HASH_BITS: u32 = 23;
/// The clip never starts exactly on a stored frame, so it is read at
/// several starting points inside one frame.
const SHIFTS: usize = 4;
/// A hash found more often than this is a held note or a drum loop. It says
/// little about the song and would take most of the time.
const COMMON: usize = 400;
/// Places closer than this many frames, about two seconds, count as one.
const APART: u32 = 86;
/// Songs that get a careful second look.
const FINALISTS: usize = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Found,
    Unknown,
    TooQuiet,
}

#[derive(Clone, Debug)]
pub struct Match {
    pub song: u32,
    /// Position in the song where the clip starts, in frames.
    pub start: i32,
    /// Other places in the song that fit almost as well, because it repeats.
    pub repeats: Vec<i32>,
    /// Hashes that agree on that position.
    pub votes: u32,
    /// Peaks of the clip that sit on a peak of the song.
    pub shared: Vec<Peak>,
    /// Every peak of the clip, in the reading that fits best.
    pub heard: Vec<Peak>,
    /// How far the shared peaks are above chance, in standard deviations.
    pub score: f32,
    pub speed: f32,
}

#[derive(Clone, Debug)]
pub struct Search {
    pub outcome: Outcome,
    pub best: Option<Match>,
    pub second: Option<Match>,
    /// Peaks heard in the clip. `best.shared` is always a part of these.
    pub heard: Vec<Peak>,
    /// Votes by starting position around the winner, for display.
    pub shifts: Vec<(i32, u32)>,
}

#[derive(Default)]
pub struct Index {
    songs: Vec<Option<Vec<Peak>>>,
    /// For every song and pitch, how likely a random moment has a peak there.
    usual: Vec<Vec<f32>>,
    /// Where each hash starts in `entries`.
    first: Vec<u32>,
    entries: Vec<(u32, u32)>,
    stale: bool,
}

fn hashes(peaks: &[Peak], pairs: usize, mut each: impl FnMut(u32, u32)) {
    for (i, a) in peaks.iter().enumerate() {
        let mut made = 0;
        for b in &peaks[i + 1..] {
            let gap = b.frame - a.frame;
            if gap > FARTHEST || made == pairs {
                break;
            }
            let rise = b.bin as i32 - a.bin as i32;
            if gap < NEAREST || rise.abs() > PITCH_SPAN {
                continue;
            }
            each((a.bin as u32) << 14 | ((rise + 128) as u32) << 6 | gap, a.frame);
            made += 1;
        }
    }
}

/// The chance that a peak of the clip meets one of the song by accident, by
/// pitch: within one frame and one bin of it, at a random place in the song.
fn usual(peaks: &[Peak]) -> Vec<f32> {
    let mut count = vec![0.0f32; BINS + 2];
    for p in peaks {
        count[p.bin as usize + 1] += 1.0;
    }
    let frames = peaks.last().map_or(1, |p| p.frame + 1) as f32;
    count.windows(3).map(|w| (3.0 * (w[0] + w[1] + w[2] + 1.0) / frames).min(0.6)).collect()
}

impl Index {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(&mut self, peaks: Vec<Peak>) -> u32 {
        self.usual.push(usual(&peaks));
        self.songs.push(Some(peaks));
        self.stale = true;
        self.songs.len() as u32 - 1
    }

    pub fn remove(&mut self, song: u32) {
        if let Some(slot) = self.songs.get_mut(song as usize) {
            *slot = None;
            self.usual[song as usize] = Vec::new();
            self.stale = true;
        }
    }

    pub fn peaks(&self, song: u32) -> &[Peak] {
        self.songs.get(song as usize).and_then(|s| s.as_deref()).unwrap_or(&[])
    }

    pub fn hash_count(&self) -> usize {
        self.entries.len()
    }

    /// Sorts everything by hash. Does nothing when nothing has changed.
    pub fn build(&mut self) {
        if !self.stale && !self.first.is_empty() {
            return;
        }
        let mut first = vec![0u32; (1 << HASH_BITS) + 1];
        for peaks in self.songs.iter().flatten() {
            hashes(peaks, PAIRS, |h, _| first[h as usize + 1] += 1);
        }
        for i in 1..first.len() {
            first[i] += first[i - 1];
        }
        let mut next = first.clone();
        let mut entries = vec![(0, 0); *first.last().unwrap() as usize];
        for (song, peaks) in self.songs.iter().enumerate() {
            hashes(peaks.as_deref().unwrap_or(&[]), PAIRS, |h, frame| {
                entries[next[h as usize] as usize] = (song as u32, frame);
                next[h as usize] += 1;
            });
        }
        self.first = first;
        self.entries = entries;
        self.stale = false;
    }

    /// Searches at normal speed, then at the other `speeds` if that fails.
    pub fn search(&mut self, samples: &[f32], speeds: &[f32], rule: impl Fn(&Search) -> bool) -> Search {
        self.build();
        self.search_built(samples, speeds, rule)
    }

    /// The same search in the index as last built, so threads can share it.
    pub fn search_built(&self, samples: &[f32], speeds: &[f32], rule: impl Fn(&Search) -> bool) -> Search {
        let mut result = self.search_once(samples, 1.0);
        if result.outcome == Outcome::TooQuiet {
            return result;
        }
        if rule(&result) {
            result.outcome = Outcome::Found;
            return result;
        }
        let mut other: Option<Search> = None;
        for &speed in speeds {
            // A song played 2% too fast is slowed down again by 2%.
            let s = self.search_once(&change_speed(samples, 1.0 / speed as f64), speed);
            if rule(&s) && other.as_ref().map_or(true, |o| evidence(&s) > evidence(o)) {
                other = Some(s);
            }
        }
        if let Some(mut s) = other {
            s.outcome = Outcome::Found;
            return s;
        }
        result
    }

    /// One search at one speed, in the index as last built. Leaves the
    /// decision open.
    pub fn search_once(&self, samples: &[f32], speed: f32) -> Search {
        let mut readings: Vec<Vec<Peak>> = Vec::new();
        // Other speeds are many, so each gets half the readings.
        for s in (0..SHIFTS).step_by(if speed == 1.0 { 1 } else { 2 }) {
            readings.push(find_peaks(samples.get(s * HOP / SHIFTS..).unwrap_or(&[])));
        }
        let heard = readings[0].clone();
        let mut search = Search { outcome: Outcome::Unknown, best: None, second: None, heard, shifts: vec![] };
        if search.heard.len() < 8 {
            search.outcome = Outcome::TooQuiet;
            return search;
        }
        if self.first.is_empty() {
            return search;
        }

        // Votes for every song and starting position, in one long row. The clip
        // may start before the song does, by at most its own length.
        let before = readings.iter().filter_map(|r| r.last()).map(|p| p.frame).max().unwrap_or(0) as usize + 1;
        let mut row = Vec::with_capacity(self.songs.len() + 1);
        let mut end = 1;
        for song in &self.songs {
            row.push(end);
            end += song.as_ref().and_then(|p| p.last()).map_or(0, |p| p.frame as usize + 1 + before + 1);
        }
        let mut votes = vec![0u32; end + 1];
        for reading in &readings {
            hashes(reading, CLIP_PAIRS, |h, frame| {
                let (a, b) = (self.first[h as usize] as usize, self.first[h as usize + 1] as usize);
                if b - a > COMMON {
                    return;
                }
                for &(song, at) in &self.entries[a..b] {
                    votes[row[song as usize] + before + at as usize - frame as usize] += 1;
                }
            });
        }
        row.push(end);
        let near = |i: usize| votes[i - 1] + votes[i] + votes[i + 1];
        let place = |song: usize, i: usize| i as i32 - row[song] as i32 - before as i32;
        let mut order: Vec<(u32, u32, i32)> = Vec::new();
        for song in 0..self.songs.len() {
            let mut lead = (0, 0);
            for i in row[song]..row[song + 1] {
                let n = near(i);
                if n > lead.0 {
                    lead = (n, i);
                }
            }
            if lead.0 > 0 {
                order.push((lead.0, song as u32, place(song, lead.1)));
            }
        }
        order.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        order.truncate(FINALISTS);

        let mut finalists: Vec<Match> = order
            .iter()
            .map(|&(n, song, start)| self.verify(song, start, n, &readings, speed))
            .collect();
        finalists.sort_by(|a, b| b.score.total_cmp(&a.score).then(a.song.cmp(&b.song)));
        let mut finalists = finalists.into_iter();
        search.best = finalists.next();
        search.second = finalists.next();
        if let Some(best) = &search.best {
            search.heard = best.heard.clone();
            let (from, to) = (row[best.song as usize] as i32, row[best.song as usize + 1] as i32);
            let at = |start: i32| from + before as i32 + start;
            let mut repeats: Vec<(u32, i32)> = Vec::new();
            for i in from as usize..to as usize {
                let (n, start) = (near(i), place(best.song as usize, i));
                if n * 10 < best.votes * 7 || start.abs_diff(best.start) < APART {
                    continue;
                }
                match repeats.last_mut() {
                    Some(last) if start.abs_diff(last.1) < APART => *last = (*last).max((n, start)),
                    _ => repeats.push((n, start)),
                }
            }
            search.shifts = (best.start - 60..=best.start + 60)
                .map(|start| (start, if (from..to).contains(&at(start)) { near(at(start) as usize) } else { 0 }))
                .collect();
            if let Some(best) = &mut search.best {
                best.repeats = repeats.into_iter().map(|r| r.1).collect();
            }
        }
        search
    }

    /// Lays the clip's peaks over the song and counts how many coincide,
    /// compared with how many would by accident.
    fn verify(&self, song: u32, start: i32, votes: u32, readings: &[Vec<Peak>], speed: f32) -> Match {
        let peaks = self.peaks(song);
        let usual = &self.usual[song as usize];
        let mut exact = 0;
        let mut best = Match { song, start, repeats: vec![], votes, shared: vec![], heard: vec![], score: 0.0, speed };
        for reading in readings {
            for at in start - 1..=start + 1 {
                let length = reading.last().map_or(0, |p| p.frame as i32) + 1;
                let from = peaks.partition_point(|p| (p.frame as i32) < at - 1);
                let to = peaks.partition_point(|p| (p.frame as i32) < at + length + 1);
                let window = &peaks[from..to];
                let shared: Vec<Peak> = reading
                    .iter()
                    .filter(|q| {
                        let f = q.frame as i32 + at;
                        let i = window.partition_point(|p| (p.frame as i32) < f - 1);
                        window[i..]
                            .iter()
                            .take_while(|p| p.frame as i32 <= f + 1)
                            .any(|p| p.bin.abs_diff(q.bin) <= 1)
                    })
                    .copied()
                    .collect();
                let (mut expected, mut spread) = (0.0f32, 0.0f32);
                for q in reading {
                    let chance = usual[q.bin as usize];
                    expected += chance;
                    spread += chance * (1.0 - chance);
                }
                let score = (shared.len() as f32 - expected) / libm::sqrtf(spread.max(0.5));
                // Of equally good places, the one that needs no tolerance.
                let hits = shared.iter().filter(|q| window.binary_search(&Peak { frame: (q.frame as i32 + at).max(0) as u32, bin: q.bin }).is_ok()).count();
                if score > best.score || (score == best.score && hits > exact) {
                    exact = hits;
                    best = Match { start: at, shared, heard: reading.clone(), score, ..best };
                }
            }
        }
        best
    }
}

/// Other playback speeds that are tried when normal speed finds nothing.
pub const SPEEDS: [f32; 10] = [0.95, 0.96, 0.97, 0.98, 0.99, 1.01, 1.02, 1.03, 1.04, 1.05];

/// How strong the case for the first song is: how far its peaks are above
/// the runner-up's, times its lead in votes, times the share of the clip it
/// explains. The runner-up shows what a wrong song reaches in this clip, so
/// songs that share an instrument or a drum loop do not pass for each other.
pub fn evidence(s: &Search) -> f32 {
    let Some(best) = &s.best else { return 0.0 };
    let (score, votes) = s.second.as_ref().map_or((0.0, 0), |m| (m.score.max(0.0), m.votes));
    let margin = (best.score - score).max(0.0);
    let lead = (best.votes as f32 - votes as f32).max(0.0) / libm::sqrtf(votes as f32 + 3.0);
    margin * lead * best.shared.len() as f32 / best.heard.len().max(1) as f32
}

/// Whether the evidence is strong enough to say a name. Trying ten more
/// speeds gives chance ten more tries, so those need more.
pub fn is_sure(s: &Search) -> bool {
    let normal = s.best.as_ref().map_or(true, |m| m.speed == 1.0);
    evidence(s) > if normal { SURE } else { SURE_AT_OTHER_SPEED }
}

const SURE: f32 = 6.5;
const SURE_AT_OTHER_SPEED: f32 = 12.0;

/// Seconds of sound at which a listener looks for an answer, and whether it
/// also tries other speeds then.
pub fn checks() -> impl Iterator<Item = (f32, bool)> {
    (4..=24).map(|half| (half as f32 / 2.0, matches!(half, 12 | 18 | 24)))
}
