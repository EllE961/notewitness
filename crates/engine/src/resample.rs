//! Band-limited resampling with a Hann-windowed sinc.

use crate::RATE;

const ZEROS: f64 = 12.0;
const STEPS: usize = 256;

/// Converts mono sound from `from` samples per second to the engine's rate.
pub fn resample(input: &[f32], from: u32) -> Vec<f32> {
    if from == RATE {
        return input.to_vec();
    }
    if from == 0 {
        return Vec::new();
    }
    stretch(input, from as f64 / RATE as f64)
}

/// Plays the sound `speed` times as fast, so pitch and tempo move together.
pub fn change_speed(input: &[f32], speed: f64) -> Vec<f32> {
    if (speed - 1.0).abs() < 1e-9 {
        return input.to_vec();
    }
    stretch(input, speed)
}

fn stretch(input: &[f32], ratio: f64) -> Vec<f32> {
    if input.is_empty() || !ratio.is_finite() || ratio <= 0.0 {
        return Vec::new();
    }
    let cutoff = if ratio > 1.0 { 0.95 / ratio } else { 1.0 };
    let reach = ZEROS / cutoff;
    let size = (reach * STEPS as f64) as usize + 2;
    let table: Vec<f32> = (0..size)
        .map(|i| {
            let x = i as f64 / STEPS as f64;
            if x >= reach {
                return 0.0;
            }
            let p = core::f64::consts::PI * x * cutoff;
            let sinc = if i == 0 { 1.0 } else { libm::sin(p) / p };
            let window = 0.5 + 0.5 * libm::cos(core::f64::consts::PI * x / reach);
            (cutoff * sinc * window) as f32
        })
        .collect();
    let count = (input.len() as f64 / ratio) as usize;
    (0..count)
        .map(|i| {
            let centre = i as f64 * ratio;
            let first = libm::ceil(centre - reach).max(0.0) as usize;
            let last = (libm::floor(centre + reach) as usize).min(input.len() - 1);
            let mut sum = 0.0f32;
            for (j, v) in input[first..=last].iter().enumerate() {
                let d = ((first + j) as f64 - centre).abs() * STEPS as f64;
                sum += v * table[(d + 0.5) as usize];
            }
            sum
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f64, rate: u32, seconds: f64) -> Vec<f32> {
        (0..(rate as f64 * seconds) as usize)
            .map(|i| (2.0 * std::f64::consts::PI * hz * i as f64 / rate as f64).sin() as f32)
            .collect()
    }

    fn loudness(x: &[f32]) -> f32 {
        (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
    }

    #[test]
    fn keeps_what_fits_and_removes_what_would_fold_back() {
        for rate in [16_000, 44_100, 48_000] {
            let kept = resample(&tone(1000.0, rate, 1.0), rate);
            assert!((kept.len() as i64 - RATE as i64).abs() <= 1);
            assert!((loudness(&kept) - 0.707).abs() < 0.02);
            let gone = resample(&tone(7500.0, rate, 1.0), rate);
            assert!(loudness(&gone[200..gone.len() - 200]) < 0.01);
        }
    }

    #[test]
    fn survives_nothing_and_nonsense() {
        assert!(resample(&[], 48_000).is_empty());
        assert!(resample(&[1.0], 0).is_empty());
        assert!(change_speed(&[1.0, 2.0], f64::NAN).is_empty());
    }
}
