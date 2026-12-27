//! Radix-2 FFT. Trigonometry comes from `libm`, not the platform, so the
//! browser and the terminal compute the same bits.

pub struct Fft {
    n: usize,
    cos: Vec<f32>,
    sin: Vec<f32>,
    rev: Vec<u32>,
}

impl Fft {
    pub fn new(n: usize) -> Self {
        assert!(n.is_power_of_two() && n >= 2);
        let bits = n.trailing_zeros();
        let angle = |i: usize| -2.0 * core::f64::consts::PI * i as f64 / n as f64;
        Fft {
            n,
            cos: (0..n / 2).map(|i| libm::cos(angle(i)) as f32).collect(),
            sin: (0..n / 2).map(|i| libm::sin(angle(i)) as f32).collect(),
            rev: (0..n as u32).map(|i| i.reverse_bits() >> (32 - bits)).collect(),
        }
    }

    pub fn run(&self, re: &mut [f32], im: &mut [f32]) {
        let n = self.n;
        assert!(re.len() == n && im.len() == n);
        for i in 0..n {
            let j = self.rev[i] as usize;
            if i < j {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut half = 1;
        while half < n {
            let step = n / (2 * half);
            for start in (0..n).step_by(2 * half) {
                for k in 0..half {
                    let (c, s) = (self.cos[k * step], self.sin[k * step]);
                    let (a, b) = (start + k, start + k + half);
                    let tr = re[b] * c - im[b] * s;
                    let ti = re[b] * s + im[b] * c;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
            }
            half *= 2;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agrees_with_the_definition() {
        let n = 64;
        let x: Vec<f32> = (0..n).map(|i| ((i * i * 7 + 3) % 31) as f32 - 15.0).collect();
        let (mut re, mut im) = (x.clone(), vec![0.0; n]);
        Fft::new(n).run(&mut re, &mut im);
        for k in 0..n {
            let (mut r, mut i) = (0.0f64, 0.0f64);
            for (t, v) in x.iter().enumerate() {
                let a = -2.0 * std::f64::consts::PI * (k * t) as f64 / n as f64;
                r += *v as f64 * a.cos();
                i += *v as f64 * a.sin();
            }
            assert!((r - re[k] as f64).abs() < 1e-3 && (i - im[k] as f64).abs() < 1e-3);
        }
    }
}
