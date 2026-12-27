//! Recognises a recording from a few seconds of it.
//!
//! Sound becomes a sparse map of spectral peaks, neighbouring peaks become
//! hashes, and a song wins when many hashes agree on one time shift.
//! The method follows Avery Wang, "An Industrial-Strength Audio Search
//! Algorithm" (ISMIR 2003).

mod fft;
mod index;
mod peaks;
mod resample;
mod store;

pub use index::{checks, evidence, is_sure, Index, Match, Outcome, Search, SPEEDS};
pub use peaks::{find_peaks, Peak, BINS, HOP, WINDOW};
pub use resample::{change_speed, resample};
pub use store::{decode_peaks, encode_peaks, StoreError};

/// Samples per second everything inside the engine works at.
pub const RATE: u32 = 11_025;

pub fn frames_to_seconds(frames: f32) -> f32 {
    frames * HOP as f32 / RATE as f32
}
