"""Builds the songs that come with the app.

    python scripts/catalogue.py <songs.json> <folder with the full songs>

Writes app/public/catalogue: songs.json (titles, sources, licences), peaks.bin
(the peak map of every full song) and one short clip per song. Full songs are
read from the folder and never copied. Needs ffmpeg and a release build.
"""
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app/public/catalogue"
TOOL = ROOT / "target/release" / ("notewitness.exe" if os.name == "nt" else "notewitness")
CLIP = 20
CREDITS = {
    "Musopen, Chopin": "Frédéric Chopin, recorded for Musopen",
    "Musopen, Chopin, Higuchi": "Frédéric Chopin, played by Aya Higuchi",
    "Kimiko Ishizaka, Bach": "J. S. Bach, played by Kimiko Ishizaka",
}


def tidy(title, artist):
    title = re.sub(r"\s+", " ", title.replace("_", " ")).strip()
    title = re.sub(rf"^{re.escape(artist)} - ", "", title)
    title = re.sub(r"^HYPER METAL ! - \d+ ", "", title)
    title = re.sub(r"^Variatio (\d+)( a \d Clav\.)?", r"Goldberg Variation \1,", title)
    return re.sub(r"\s+([!?:])", r"\1", title).replace(",.", ",")


def make(song, folder):
    full = folder / f"{song['sha1']}.mp3"
    peaks = bytes.fromhex(subprocess.run([TOOL, "peaks", full], check=True, capture_output=True, text=True).stdout.strip())
    name = song["sha1"][:10]
    start = round(song["seconds"] * 0.35)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-t", str(CLIP), "-i", full, "-map", "0:a:0", "-map_metadata", "-1",
         "-ac", "1", "-ar", "44100", "-b:a", "72k", OUT / f"{name}.mp3"],
        check=True,
    )
    artist = song["artist"].split(", ")[0]
    return peaks, {
        "id": name,
        "title": tidy(song["title"], artist),
        "artist": CREDITS.get(song["artist"], artist),
        "seconds": song["seconds"],
        "clip": f"./catalogue/{name}.mp3",
        "clipStart": start,
        "release": song["release"],
        "source": f"https://archive.org/details/{song['item']}",
        "licence": "https://creativecommons.org/publicdomain/zero/1.0/",
    }


def main():
    songs = [s for s in json.loads(Path(sys.argv[1]).read_text("utf8")) if s["role"] == "known"]
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.mp3"):
        old.unlink()
    with ThreadPoolExecutor(4) as pool:
        made = list(pool.map(lambda s: make(s, Path(sys.argv[2])), songs))
    made.sort(key=lambda m: (m[1]["title"].lower(), m[1]["id"]))
    blob, table = b"", []
    for peaks, row in made:
        table.append({**row, "at": len(blob), "size": len(peaks)})
        blob += peaks
    (OUT / "peaks.bin").write_bytes(blob)
    (OUT / "songs.json").write_text(json.dumps(table, ensure_ascii=False, indent=1) + "\n", "utf8")
    clips = sum(f.stat().st_size for f in OUT.glob("*.mp3"))
    print(f"{len(table)} songs, peaks {len(blob) / 1024:.0f} KB, clips {clips / 1e6:.1f} MB")


main()
