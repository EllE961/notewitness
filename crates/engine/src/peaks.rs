//! Spectral peaks: the points that stay when noise covers the rest.

use crate::fft::Fft;

pub const WINDOW: usize = 1024;
pub const HOP: usize = 256;
pub const BINS: usize = WINDOW / 2;

/// A peak must be the loudest point this many frames and bins around it.
const REACH_TIME: usize = 9;
const REACH_BINS: usize = 10;
/// Below about 50 Hz there is mostly rumble.
const LOWEST_BIN: usize = 5;
/// Power under which a point counts as silence, for samples within -1 to 1.
const FLOOR: f32 = 1e-5;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Peak {
    pub frame: u32,
    pub bin: u16,
}

/// Peaks in order of time, then pitch.
pub fn find_peaks(samples: &[f32]) -> Vec<Peak> {
    if samples.len() < WINDOW {
        return Vec::new();
    }
    let frames = (samples.len() - WINDOW) / HOP + 1;
    let power = spectrogram(samples, frames);

    // Largest value nearby, first along pitch and then along time.
    let mut wide = vec![0.0f32; power.len()];
    let mut scratch = Vec::new();
    for (row, out) in power.chunks_exact(BINS).zip(wide.chunks_exact_mut(BINS)) {
        sliding_max(row, out, REACH_BINS, &mut scratch);
    }
    let mut peaks = Vec::new();
    for t in 0..frames {
        let from = t.saturating_sub(REACH_TIME);
        let to = (t + REACH_TIME).min(frames - 1);
        for b in LOWEST_BIN..BINS {
            let v = power[t * BINS + b];
            if v > FLOOR
                && v >= wide[t * BINS + b]
                && (from..=to).all(|u| u == t || wide[u * BINS + b] < v)
            {
                peaks.push(Peak { frame: t as u32, bin: b as u16 });
            }
        }
    }
    peaks
}

fn spectrogram(samples: &[f32], frames: usize) -> Vec<f32> {
    let fft = Fft::new(WINDOW);
    let window: Vec<f32> = (0..WINDOW)
        .map(|i| {
            let a = 2.0 * core::f64::consts::PI * i as f64 / WINDOW as f64;
            (0.5 - 0.5 * libm::cos(a)) as f32
        })
        .collect();
    let mut power = vec![0.0f32; frames * BINS];
    let (mut re, mut im) = (vec![0.0f32; WINDOW], vec![0.0f32; WINDOW]);
    // Two real frames fit in one complex transform.
    for t in (0..frames).step_by(2) {
        let pair = t + 1 < frames;
        for i in 0..WINDOW {
            re[i] = clean(samples[t * HOP + i]) * window[i];
            im[i] = if pair { clean(samples[(t + 1) * HOP + i]) * window[i] } else { 0.0 };
        }
        fft.run(&mut re, &mut im);
        for b in 1..BINS {
            let (r1, i1, r2, i2) = (re[b], im[b], re[WINDOW - b], im[WINDOW - b]);
            let (ar, ai) = (r1 + r2, i1 - i2);
            power[t * BINS + b] = (ar * ar + ai * ai) * 0.25;
            if pair {
                let (br, bi) = (i1 + i2, r2 - r1);
                power[(t + 1) * BINS + b] = (br * br + bi * bi) * 0.25;
            }
        }
    }
    power
}

fn clean(v: f32) -> f32 {
    if v.is_finite() { v.clamp(-4.0, 4.0) } else { 0.0 }
}

/// Maximum over `reach` neighbours on both sides, in linear time.
fn sliding_max(row: &[f32], out: &mut [f32], reach: usize, queue: &mut Vec<usize>) {
    queue.clear();
    let mut head = 0;
    for i in 0..row.len() + reach {
        if i < row.len() {
            while queue.len() > head && row[*queue.last().unwrap()] <= row[i] {
                queue.pop();
            }
            queue.push(i);
        }
        if i >= reach {
            let at = i - reach;
            while queue[head] + reach < at {
                head += 1;
            }
            out[at] = row[queue[head]];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::RATE;

    #[test]
    fn silence_and_short_sounds_have_no_peaks() {
        assert!(find_peaks(&[]).is_empty());
        assert!(find_peaks(&[0.3; WINDOW - 1]).is_empty());
        assert!(find_peaks(&vec![0.0; 20_000]).is_empty());
        find_peaks(&vec![f32::NAN; 20_000]);
        find_peaks(&vec![f32::INFINITY; 20_000]);
    }

    #[test]
    fn a_beep_becomes_a_peak_at_its_pitch_and_time() {
        let mut x = vec![0.0f32; RATE as usize * 2];
        for i in 0..1500 {
            let fade = (std::f32::consts::PI * i as f32 / 1500.0).sin();
            x[11_025 + i] = fade * (2.0 * std::f32::consts::PI * 1000.0 * i as f32 / RATE as f32).sin();
        }
        let peaks = find_peaks(&x);
        let bin = 1000.0 * WINDOW as f32 / RATE as f32;
        let frame = (11_025 + 750 - WINDOW / 2) as f32 / HOP as f32;
        assert!(peaks.iter().any(|p| (p.bin as f32 - bin).abs() <= 1.0 && (p.frame as f32 - frame).abs() <= 1.0));
    }

    #[test]
    fn sliding_max_matches_the_slow_way() {
        let row: Vec<f32> = (0..97).map(|i| ((i * 37 + 11) % 53) as f32).collect();
        let mut out = vec![0.0; row.len()];
        sliding_max(&row, &mut out, 6, &mut Vec::new());
        for i in 0..row.len() {
            let slow = row[i.saturating_sub(6)..(i + 7).min(row.len())].iter().cloned().fold(0.0, f32::max);
            assert_eq!(out[i], slow);
        }
    }
}
