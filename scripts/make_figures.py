"""Draws the figures of the README from docs/results.json.

    python scripts/make_figures.py
"""
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
BG, PANEL, GRID = "#0d0c0b", "#131211", "#24221f"
INK, SOFT, FAINT = "#ede7de", "#aaa299", "#7a736c"
EMBER, BLUE, PURPLE, GREEN = "#d95926", "#3987e5", "#9085e9", "#199e70"
plt.rcParams.update({
    "figure.facecolor": BG, "axes.facecolor": PANEL, "savefig.facecolor": BG, "axes.edgecolor": GRID,
    "axes.labelcolor": SOFT, "xtick.color": SOFT, "ytick.color": SOFT, "text.color": INK, "grid.color": GRID,
    "font.family": "DejaVu Sans", "font.size": 11, "axes.spines.top": False, "axes.spines.right": False,
})


def share(row, key="correct", of="known"):
    return 100 * row[key] / row[of]


def main():
    rows = json.loads((ROOT / "docs/results.json").read_text("utf8"))["rows"]
    lengths = sorted({r["seconds"] for r in rows if r["group"] == "length"})
    fig, (left, right) = plt.subplots(1, 2, figsize=(12, 4.8), width_ratios=[1.35, 1])
    for db, color, label in [(10, GREEN, "10 dB quieter"), (5, BLUE, "5 dB quieter"), (0, PURPLE, "as loud as the music"), (-5, EMBER, "5 dB louder")]:
        line = [share(next(r for r in rows if r["group"] == "length" and r["seconds"] == s and r["db"] == db)) for s in lengths]
        left.plot(lengths, line, color=color, lw=2.2, marker="o", ms=6, label=f"noise {label}")
    left.set(xlabel="Length of the clip in seconds", ylabel="Songs named correctly, %", ylim=(0, 103), xticks=lengths)
    left.set_xticklabels([f"{s:g}" for s in lengths])
    left.set_title("One look at a clip of fixed length", loc="left", fontsize=13, pad=12)
    left.legend(frameon=False, labelcolor=SOFT, loc="lower right")
    left.grid(axis="y")

    live = [r for r in rows if r["group"] == "live"]
    names = {("steady", 5.0): "rain, 5 dB quieter", ("steady", 0.0): "rain, as loud", ("babble", 5.0): "voices, 5 dB quieter", ("babble", 0.0): "voices, as loud"}
    label = [f"played 2% too fast" if r["speed"] != 1 else names[(r["noise"], r["db"])] for r in live]
    place = range(len(live))[::-1]
    right.barh(place, [share(r) for r in live], color=GREEN, height=0.36, label="known songs named")
    right.barh([p - 0.38 for p in place], [share(r, "false_names", "unknown") for r in live], color=EMBER, height=0.24, label="unknown songs given a name")
    for p, r in zip(place, live):
        right.text(share(r) - 2, p, f"{share(r):.1f}%", va="center", ha="right", color=BG, fontsize=10, weight="bold")
        false = share(r, "false_names", "unknown")
        right.text(false + 1.5, p - 0.38, f"{false:.1f}%", va="center", color=SOFT, fontsize=9)
    right.set(yticks=list(place), xlim=(0, 101), xlabel="%")
    right.set_yticklabels(label)
    right.tick_params(axis="y", length=0)
    right.set_title("Listening as the app does, 12 s at most", loc="left", fontsize=13, pad=12)
    right.legend(frameon=False, labelcolor=SOFT, loc="upper center", bbox_to_anchor=(0.4, -0.14), ncol=2, fontsize=9.5)
    fig.tight_layout()
    fig.savefig(ROOT / "docs/assets/results.png", dpi=160)


main()
