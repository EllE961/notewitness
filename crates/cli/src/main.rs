mod audio;
mod damage;
mod eval;

use notewitness_engine::{decode_peaks, encode_peaks, find_peaks, frames_to_seconds, is_sure, Index, Outcome, SPEEDS};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

const HELP: &str = "notewitness: names a song from a few seconds of it

  notewitness index <folder> <library.json>   learn every song in a folder
  notewitness match <library.json> <clip>     name a clip
  notewitness peaks <file>                    print a song's peaks as hexadecimal
  notewitness eval <songs.json> <folder> <report.json> [tune|final] [groups]
  notewitness clips <songs.json> <folder> <out>   the same clips as WAV files

Reading sound files needs ffmpeg.";

#[derive(Serialize, Deserialize)]
struct Library {
    songs: Vec<Song>,
}

#[derive(Serialize, Deserialize)]
struct Song {
    title: String,
    seconds: f32,
    /// Peaks in the engine's compact form, as hexadecimal text.
    peaks: String,
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match args[..] {
        ["index", folder, library] => index(Path::new(folder), Path::new(library)),
        ["match", library, clip] => recognise(Path::new(library), Path::new(clip)),
        ["peaks", file] => peaks(Path::new(file)),
        ["clips", songs, folder, out] => eval::clips(songs, folder, out),
        ["eval", songs, folder, report] => eval::run(songs, folder, report, "tune", ""),
        ["eval", songs, folder, report, split] => eval::run(songs, folder, report, split, ""),
        ["eval", songs, folder, report, split, only] => eval::run(songs, folder, report, split, only),
        _ => {
            println!("{HELP}");
            return ExitCode::from(if args.is_empty() || args == ["--help"] { 0 } else { 64 });
        }
    };
    match done {
        Ok(code) => code,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

fn index(folder: &Path, library: &Path) -> Result<ExitCode, String> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(folder)
        .map_err(|e| format!("{}: {e}", folder.display()))?
        .filter_map(|f| Some(f.ok()?.path()))
        .filter(|p| p.is_file())
        .collect();
    files.sort();
    let mut songs = Vec::new();
    for file in files {
        let title = file.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        match audio::read(&file) {
            Ok(samples) => {
                let peaks = encode_peaks(&find_peaks(&samples));
                println!("{title}  {:.0} s  {} bytes", audio::seconds(&samples), peaks.len());
                songs.push(Song { title, seconds: audio::seconds(&samples), peaks: hex(&peaks) });
            }
            Err(e) => eprintln!("skipped: {e}"),
        }
    }
    if songs.is_empty() {
        return Err("no readable sound files in that folder".into());
    }
    let text = serde_json::to_string(&Library { songs }).map_err(|e| e.to_string())?;
    std::fs::write(library, text).map_err(|e| e.to_string())?;
    Ok(ExitCode::SUCCESS)
}

fn peaks(file: &Path) -> Result<ExitCode, String> {
    println!("{}", hex(&encode_peaks(&find_peaks(&audio::read(file)?))));
    Ok(ExitCode::SUCCESS)
}

fn recognise(library: &Path, clip: &Path) -> Result<ExitCode, String> {
    let text = std::fs::read_to_string(library).map_err(|e| format!("{}: {e}", library.display()))?;
    let library: Library = serde_json::from_str(&text).map_err(|e| format!("not a library file: {e}"))?;
    let mut index = Index::new();
    for song in &library.songs {
        let bytes = unhex(&song.peaks).ok_or("the library file is damaged")?;
        index.add(decode_peaks(&bytes).map_err(|_| "the library file is damaged")?);
    }
    let mut samples = audio::read(clip)?;
    samples.truncate(12 * notewitness_engine::RATE as usize);
    let result = index.search(&samples, &SPEEDS, is_sure);
    match (result.outcome, result.best) {
        (Outcome::Found, Some(m)) => {
            let at = frames_to_seconds(m.start as f32).max(0.0) as u32;
            println!("{}", library.songs[m.song as usize].title);
            println!("  from {}:{:02}, {} of {} peaks agree, score {:.1}", at / 60, at % 60, m.shared.len(), result.heard.len(), m.score);
            if m.speed != 1.0 {
                println!("  played at {:.1}% of normal speed", m.speed * 100.0);
            }
            Ok(ExitCode::SUCCESS)
        }
        (Outcome::TooQuiet, _) => {
            println!("Too little sound to tell.");
            Ok(ExitCode::from(3))
        }
        _ => {
            println!("I don't know this one.");
            Ok(ExitCode::from(2))
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 || !text.is_ascii() {
        return None;
    }
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok()).collect()
}
