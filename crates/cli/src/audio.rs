//! Reads sound through ffmpeg, so every format it knows works here.

use notewitness_engine::RATE;
use std::path::Path;
use std::process::{Command, Stdio};

pub fn read(path: &Path) -> Result<Vec<f32>, String> {
    if !path.is_file() {
        return Err(format!("{} is not a file", path.display()));
    }
    // Decode at 44,100 and let the engine lower the rate, as the browser does.
    let out = Command::new("ffmpeg")
        .args(["-v", "error", "-nostdin", "-threads", "1", "-i"])
        .arg(path)
        .args(["-map", "0:a:0", "-ac", "1", "-ar", "44100", "-f", "f32le", "-"])
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("ffmpeg is needed to read sound files: {e}"))?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr);
        return Err(format!("{}: {}", path.display(), why.lines().last().unwrap_or("cannot be read")));
    }
    let samples: Vec<f32> = out.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    Ok(notewitness_engine::resample(&samples, 44_100))
}

pub fn seconds(samples: &[f32]) -> f32 {
    samples.len() as f32 / RATE as f32
}

/// Like `read`, but keeps the result in a file next to the original, as
/// measuring reads the same songs many times.
pub fn read_once(path: &Path) -> Result<Vec<f32>, String> {
    let kept = path.with_extension("f32");
    if let Ok(bytes) = std::fs::read(&kept) {
        return Ok(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect());
    }
    let samples = read(path)?;
    let bytes: Vec<u8> = samples.iter().flat_map(|v| v.to_le_bytes()).collect();
    std::fs::write(&kept, bytes).map_err(|e| format!("{}: {e}", kept.display()))?;
    Ok(samples)
}

/// A 16 bit mono WAV file at the engine's rate.
pub fn wav(samples: &[f32]) -> Vec<u8> {
    let size = samples.len() as u32 * 2;
    let peak = samples.iter().fold(1e-6f32, |m, v| m.max(v.abs()));
    let mut b = Vec::with_capacity(44 + size as usize);
    b.extend(b"RIFF");
    b.extend((36 + size).to_le_bytes());
    b.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    b.extend(RATE.to_le_bytes());
    b.extend((RATE * 2).to_le_bytes());
    b.extend(b"\x02\0\x10\0data");
    b.extend(size.to_le_bytes());
    b.extend(samples.iter().flat_map(|v| ((v / peak * 0.8 * 32767.0) as i16).to_le_bytes()));
    b
}
