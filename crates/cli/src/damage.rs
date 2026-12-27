//! What happens to music between a loudspeaker and a microphone, simulated.

use notewitness_engine::RATE;

pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        let mut r = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        for _ in 0..8 {
            r.unit();
        }
        r
    }
    pub fn unit(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 40) as f32 / (1u64 << 24) as f32
    }
    pub fn below(&mut self, n: usize) -> usize {
        ((self.unit() as f64 * n as f64) as usize).min(n.saturating_sub(1))
    }
    fn normal(&mut self) -> f32 {
        (0..12).map(|_| self.unit()).sum::<f32>() - 6.0
    }
}

/// Noise with equal power in every octave, like rain or a busy street.
pub fn steady(n: usize, r: &mut Rng) -> Vec<f32> {
    let mut b = [0.0f32; 3];
    (0..n)
        .map(|_| {
            let w = r.normal();
            b[0] = 0.99765 * b[0] + w * 0.0990460;
            b[1] = 0.96300 * b[1] + w * 0.2965164;
            b[2] = 0.57000 * b[2] + w * 1.0526913;
            b[0] + b[1] + b[2] + w * 0.1848
        })
        .collect()
}

/// Eight made-up voices: buzzing tones through moving vowel resonances,
/// switched on and off at the pace of syllables.
pub fn babble(n: usize, r: &mut Rng) -> Vec<f32> {
    let rate = RATE as f32;
    let mut out = vec![0.0f32; n];
    for _ in 0..8 {
        let base = 90.0 + 140.0 * r.unit();
        let (mut at, mut phase) = (0usize, 0.0f32);
        while at < n {
            let length = ((0.08 + 0.22 * r.unit()) * rate) as usize;
            let loud = if r.unit() < 0.25 { 0.0 } else { 0.4 + 0.6 * r.unit() };
            let formants = [300.0 + 500.0 * r.unit(), 900.0 + 1400.0 * r.unit(), 2400.0 + 800.0 * r.unit()];
            let glide = 1.0 + 0.3 * (r.unit() - 0.5);
            let mut state = [[0.0f32; 2]; 3];
            for i in 0..length.min(n - at) {
                let u = i as f32 / length as f32;
                phase += base * (1.0 + (glide - 1.0) * u) / rate;
                let pulse = if phase >= 1.0 { phase -= 1.0; 1.0 } else { 0.0 };
                let mut v = 0.0;
                for (s, f) in state.iter_mut().zip(formants) {
                    let q = 0.97f32;
                    let y = pulse + 0.02 * (r.unit() - 0.5) + 2.0 * q * (6.2831853 * f / rate).cos() * s[0] - q * q * s[1];
                    s[1] = s[0];
                    s[0] = y;
                    v += y;
                }
                out[at + i] += v * loud * (std::f32::consts::PI * u).sin();
            }
            at += length;
        }
    }
    out
}

/// Adds `noise` so the music is `db` decibels louder than it.
pub fn mix(music: &mut [f32], noise: &[f32], db: f32) {
    let power = |x: &[f32]| x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32;
    let gain = (power(music) / power(noise).max(1e-12) / 10f32.powf(db / 10.0)).sqrt();
    for (m, n) in music.iter_mut().zip(noise) {
        *m += n * gain;
    }
}

/// A phone loudspeaker: little below 400 Hz, a hump near 2 kHz, mild overload.
pub fn small_speaker(x: &mut [f32]) {
    let a = (-6.2831853 * 400.0 / RATE as f32).exp();
    for _ in 0..2 {
        let (mut low, mut _last) = (0.0f32, 0.0f32);
        for v in x.iter_mut() {
            low = a * low + (1.0 - a) * *v;
            *v -= low;
            _last = *v;
        }
    }
    let (w, q) = (6.2831853 * 2000.0 / RATE as f32, 0.85f32);
    let (mut y1, mut y2) = (0.0f32, 0.0f32);
    for v in x.iter_mut() {
        let y = *v + 2.0 * q * w.cos() * y1 - q * q * y2;
        y2 = y1;
        y1 = y;
        *v += 0.15 * y;
    }
    let peak = x.iter().fold(0.0f32, |m, v| m.max(v.abs())).max(1e-9);
    x.iter_mut().for_each(|v| *v = (*v / peak * 2.0).tanh());
}

/// A living room: a direct sound and an echo tail that fades over `seconds`.
pub fn room(x: &mut [f32], seconds: f32, r: &mut Rng) {
    let tail = (seconds * RATE as f32) as usize;
    // 400 echoes at random times stand in for a dense tail.
    let echoes: Vec<(usize, f32)> = (0..400)
        .map(|_| {
            let t = r.unit();
            ((40.0 + t * tail as f32) as usize, 0.12 * (r.unit() - 0.5).signum() * (-6.9 * t).exp())
        })
        .collect();
    let dry = x.to_vec();
    for (d, g) in echoes {
        for i in d..x.len() {
            x[i] += g * dry[i - d];
        }
    }
}

pub fn clip(x: &mut [f32]) {
    let power = (x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32).sqrt();
    x.iter_mut().for_each(|v| *v = v.clamp(-power, power));
}
