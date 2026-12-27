//! The engine for the browser: plain numbers in, JSON or bytes out.
//!
//! The page asks for memory with `room`, writes its input there, calls one
//! function, then reads `out_at` and `out_size`.

use notewitness_engine::*;
use std::cell::RefCell;
use std::fmt::Write;

#[derive(Default)]
struct State {
    index: Index,
    input: Vec<f32>,
    out: Vec<u8>,
}

thread_local!(static STATE: RefCell<State> = RefCell::default());

fn with<T>(work: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| work(&mut s.borrow_mut()))
}

/// Memory for `words` numbers of four bytes each.
#[no_mangle]
pub extern "C" fn room(words: usize) -> *mut f32 {
    with(|s| {
        s.input.clear();
        s.input.resize(words, 0.0);
        s.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn out_at() -> *const u8 {
    with(|s| s.out.as_ptr())
}

#[no_mangle]
pub extern "C" fn out_size() -> usize {
    with(|s| s.out.len())
}

/// Adds a song from its stored peaks, `bytes` long. Returns its number, or -1.
#[no_mangle]
pub extern "C" fn add(bytes: usize) -> i32 {
    with(|s| {
        let all: Vec<u8> = s.input.iter().flat_map(|v| v.to_bits().to_le_bytes()).take(bytes).collect();
        match decode_peaks(&all) {
            Ok(peaks) => s.index.add(peaks) as i32,
            Err(_) => -1,
        }
    })
}

#[no_mangle]
pub extern "C" fn remove(song: u32) {
    with(|s| s.index.remove(song));
}

/// Sorts the index now, so the first search is not slow.
#[no_mangle]
pub extern "C" fn build() {
    with(|s| s.index.build());
}

/// Turns the sound in memory into stored peaks. Returns how many there are.
#[no_mangle]
pub extern "C" fn learn(rate: u32) -> usize {
    with(|s| {
        let sound = resample(&s.input, rate);
        s.input = Vec::new();
        let peaks = find_peaks(&sound);
        s.out = encode_peaks(&peaks);
        peaks.len()
    })
}

/// Searches for the sound in memory. `deep` also tries other speeds.
#[no_mangle]
pub extern "C" fn search(rate: u32, deep: u32) {
    with(|s| {
        let sound = resample(&s.input, rate);
        let speeds: &[f32] = if deep != 0 { &SPEEDS } else { &[] };
        let found = s.index.search(&sound, speeds, is_sure);
        s.out = describe(&s.index, &found).into_bytes();
    })
}

/// Only the peaks of the sound in memory, to draw them between searches.
#[no_mangle]
pub extern "C" fn sketch(rate: u32) {
    with(|s| {
        let peaks = find_peaks(&resample(&s.input, rate));
        let mut o = String::from("{\"outcome\":\"unknown\",\"heard\":");
        points(&mut o, peaks.iter().map(|p| (p.frame as i32, p.bin)));
        o.push('}');
        s.out = o.into_bytes();
    })
}

fn describe(index: &Index, s: &Search) -> String {
    let name = match s.outcome {
        Outcome::Found => "found",
        Outcome::Unknown => "unknown",
        Outcome::TooQuiet => "quiet",
    };
    let mut o = format!("{{\"outcome\":\"{name}\",\"heard\":");
    points(&mut o, s.heard.iter().map(|p| (p.frame as i32, p.bin)));
    if let (Outcome::Found, Some(m)) = (s.outcome, &s.best) {
        let second = s.second.as_ref().map_or(0.0, |m| m.score);
        let _ = write!(
            o,
            ",\"match\":{{\"song\":{},\"start\":{},\"speed\":{},\"score\":{},\"second\":{second},\"votes\":{},\"shared\":",
            m.song, m.start, m.speed, m.score, m.votes
        );
        points(&mut o, m.shared.iter().map(|p| (p.frame as i32, p.bin)));
        let last = s.heard.last().map_or(0, |p| p.frame as i32);
        let near = index.peaks(m.song).iter().map(|p| (p.frame as i32 - m.start, p.bin));
        let _ = write!(o, ",\"repeats\":{:?}", m.repeats);
        o.push_str(",\"stored\":");
        points(&mut o, near.filter(|p| p.0 >= 0 && p.0 <= last));
        o.push_str(",\"shifts\":");
        points(&mut o, s.shifts.iter().map(|p| (p.0 - m.start, p.1)));
        o.push('}');
    }
    o.push('}');
    o
}

fn points<T: std::fmt::Display>(o: &mut String, all: impl Iterator<Item = (i32, T)>) {
    o.push('[');
    for (i, (a, b)) in all.enumerate() {
        let _ = write!(o, "{}{a},{b}", if i > 0 { "," } else { "" });
    }
    o.push(']');
}
