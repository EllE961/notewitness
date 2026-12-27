//! Compact form of a peak map: pitch in 9 bits, time as the step from the
//! peak before. Most peaks take two bytes.

use crate::peaks::{Peak, BINS};

#[derive(Debug, PartialEq, Eq)]
pub enum StoreError {
    CutShort,
    Invalid,
}

const LONG: u16 = 127;

pub fn encode_peaks(peaks: &[Peak]) -> Vec<u8> {
    let mut out = Vec::with_capacity(peaks.len() * 2 + 4);
    let mut last = 0u32;
    for p in peaks {
        let step = p.frame - last;
        last = p.frame;
        let short = step.min(LONG as u32) as u16;
        out.extend((p.bin | short << 9).to_le_bytes());
        if short == LONG {
            out.extend(step.to_le_bytes());
        }
    }
    out
}

pub fn decode_peaks(bytes: &[u8]) -> Result<Vec<Peak>, StoreError> {
    let mut peaks = Vec::with_capacity(bytes.len() / 2);
    let (mut at, mut frame) = (0, 0u32);
    while at < bytes.len() {
        let word = bytes.get(at..at + 2).ok_or(StoreError::CutShort)?;
        let word = u16::from_le_bytes([word[0], word[1]]);
        at += 2;
        let mut step = (word >> 9) as u32;
        if step == LONG as u32 {
            let long = bytes.get(at..at + 4).ok_or(StoreError::CutShort)?;
            step = u32::from_le_bytes([long[0], long[1], long[2], long[3]]);
            at += 4;
        }
        frame = frame.checked_add(step).ok_or(StoreError::Invalid)?;
        let bin = word & 511;
        if bin as usize >= BINS || frame > 1 << 22 {
            return Err(StoreError::Invalid);
        }
        peaks.push(Peak { frame, bin });
    }
    Ok(peaks)
}
