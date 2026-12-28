<div align="center">

# Notewitness

**Names a song from a few seconds of it, in your browser, and shows the evidence.**

[![check](https://img.shields.io/github/actions/workflow/status/EllE961/notewitness/check.yml?branch=main&style=flat-square&label=check&labelColor=0d0c0b&color=3987e5)](https://github.com/EllE961/notewitness/actions/workflows/check.yml)
![engine](https://img.shields.io/badge/engine-Rust%20%2B%20WebAssembly-d95926?style=flat-square&labelColor=0d0c0b)
![app](https://img.shields.io/badge/app-TypeScript%20%2B%20React-9085e9?style=flat-square&labelColor=0d0c0b)
![license](https://img.shields.io/badge/license-MIT-1f1d1b?style=flat-square&labelColor=0d0c0b)

<img src="docs/assets/listen.gif" width="100%" alt="A clip plays under a crowd of voices louder than the music. The sound builds a 3D landscape, the song's stored points drop onto it, and the places that agree light up">

[Open it in the browser](https://elle961.github.io/notewitness/) &nbsp; [How it works](docs/method.md)

</div>

Play it a song and it finds the title the way Shazam does: by the pattern of the loudest points in the sound, which
survives a noisy room and a cheap speaker. There is no server. The engine, the library and the search all run in the page,
so what your microphone hears never leaves your device.

It knows 56 songs, all free to reuse, and any you add from your own files. It cannot name the rest of the world's music.

## Highlights

- **See it happen in 3D.** The sound becomes a landscape: time across, pitch into the distance, loudness upwards. On a match
  the stored points of the song drop onto it, and the ones that agree light up. Drag to turn it, or switch to the flat picture.
- **Shows why.** Every answer opens to the points that matched, the vote that decided it, and how close the next song came.
- **Says when it does not know.** Refusing unknown songs is measured as carefully as finding known ones.
- **Try it without a microphone.** Pick a clip, bury it in rain or voices, and watch.
- **Your own songs.** Drop in audio files. Only their peak maps are kept, on your device, at about 5 KB a minute.
- **Wrong speed is fine.** It recognises music played up to 5% too fast or slow, and says by how much.
- **Small.** A 98 KB engine, and 845 KB for all 56 songs.

## Results

<img src="docs/assets/results.png" width="100%" alt="Left: share of songs named by clip length, for four levels of noise. Right: share named when listening for up to 12 seconds, from 91% to 99%, with no unknown song given a name">

Measured on songs that were never played while the engine was tuned: 200 clips of known songs and 200 of unknown ones for
every line. Listening for up to 12 seconds, as the app does:

| What was played | Named correctly | Unknown song given a name | Usual wait |
|---|---|---|---|
| Rain, 5 dB quieter than the music | 99.0% | 0 of 200 | 2 s |
| Rain, as loud as the music | 96.0% | 0 of 200 | 2.5 s |
| Voices, 5 dB quieter | 97.0% | 0 of 200 | 2 s |
| Voices, as loud | 91.0% | 0 of 200 | 2 s |
| Played 2% too fast, rain 5 dB quieter | 97.0% | 0 of 200 | 6 s |

Short clips in heavy noise are its weak side. From a single 5 second clip with noise as loud as the music it names 73.5%,
and my target was 95%. Clean clips of unknown songs were given a wrong name 0.5% to 5.5% of the time, nearly always that of
another song by the same artist.

[docs/results.md](docs/results.md) has every test, the mistakes one by one, and the same clips given to
[audfprint](https://github.com/dpwe/audfprint).

## How it works

```mermaid
flowchart LR
  A[Sound] --> B[Spectrogram]
  B --> C[Peaks<br/>loudest points nearby]
  C --> D[Hashes<br/>pairs of peaks]
  S[Library<br/>peaks of every song] --> I[Index]
  D --> V[Votes<br/>song and position]
  I --> V
  V --> E{Evidence<br/>against the runner-up}
  E -->|enough| N[Title and position]
  E -->|not enough| U[I don't know this one]
  classDef ember fill:#2a1710,stroke:#d95926,color:#ecebe6
  classDef blue fill:#0f1d30,stroke:#3987e5,color:#ecebe6
  classDef green fill:#0c231b,stroke:#199e70,color:#ecebe6
  classDef purple fill:#1c1a33,stroke:#9085e9,color:#ecebe6
  class A,B,C,D blue
  class S,I purple
  class V,E ember
  class N,U green
```

The method comes from Avery Wang's 2003 paper,
[An Industrial-Strength Audio Search Algorithm](https://www.princeton.edu/~cuff/ele201/files/Wang03-shazam.pdf). The decision
rule is my own. [docs/method.md](docs/method.md) goes through every step.

## Quickstart

**In the browser:** open [elle961.github.io/notewitness](https://elle961.github.io/notewitness/) and press Play it, or play one of the
library's songs on another device and press Listen.

**From source:** Node 22, pnpm, and Rust with the `wasm32-unknown-unknown` target.

```
git clone https://github.com/EllE961/notewitness
cd notewitness
pnpm install
pnpm engine
pnpm dev
```

**In a terminal, with your own music:** this one also needs ffmpeg.

```
cargo build --release
target/release/notewitness index ~/Music library.json
target/release/notewitness match library.json recording.m4a
```

```
Something to save
  from 0:49, 127 of 301 peaks agree, score 40.5
```

## Repository map

```
crates/engine   peaks, hashes, index, decision
crates/cli      terminal tool and measurements
crates/wasm     the engine for the browser
app             the screens, and the built-in songs
scripts         engine build, catalogue, browser check, recording, figures
docs            method, results
```

## Limitations

- It only knows its own library. It is not a replacement for a service with millions of songs, and an index of that size was
  never tried.
- It recognises recordings, not tunes. A cover, a live version or humming will not match.
- Every number above comes from noise and echo added by a program. A real phone in a real room was not measured.
- Two songs by one artist that share a drum loop or an instrument can be confused. [The results](docs/results.md) list each
  case.
- Checked in Chrome on Windows. Safari, Firefox and iPhones have not been tried.

## License

MIT for the code. The songs are CC0, with a source for each in
[app/public/catalogue](app/public/catalogue).
Not connected to Shazam or Apple.
