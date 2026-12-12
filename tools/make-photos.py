"""Build the section photos in assets/photos/ from the generated originals.

usage: python3 tools/make-photos.py <folder with the original PNGs> [slot ...] [--force]

Each slot is written at a few widths (slot-480.avif, slot-720.avif, ...), so a phone showing a card 280px wide
never downloads the file made for a 4K desktop. Each width is written twice: an AVIF (what most browsers load)
and a WebP (for the few that cannot read AVIF). The page lists them in a srcset and tells the browser how wide
the frame really is, so it picks the smallest file that is still sharp.

Quality is measured, not guessed: each file is encoded at rising quality until it scores SSIM >= 0.96 against
the resized original, so smooth pictures stay small and detailed ones get the bits they need. Files that are
already there are kept unless --force is given.

The originals are in the project files (images.rar); the member card's is image-prompts/member-card-generated.png,
copied into the same folder under the name below. The generator leaves a sparkle mark in the bottom-right
corner, so the bottom band is cropped off first. The largest width of each slot is the size the slot had before
(what a sharp 2x screen needs at its largest), so nothing on a desktop gets softer.

needs: pip install pillow numpy (Pillow 11.3+ reads and writes AVIF)
"""
import io, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "photos")
BAND = 184  # the sparkle sits inside the bottom 184px
TARGET = 0.96
QUALITY = {"avif": range(50, 91, 4), "webp": range(72, 96, 3)}
PORTRAIT = (480, 720, 1080)

# slot: (original file name, largest width, largest height or None to keep the picture's ratio, widths)
SLOTS = {
    "month-01": ("witch hazel in frost by the east gate.png", 1080, 1350, PORTRAIT),
    "month-02": ("snowdrops under the oaks in Moss Hollow.png", 1080, 1350, PORTRAIT),
    "month-03": ("daffodils along the top of Long Meadow.png", 1080, 1350, PORTRAIT),
    "month-04": ("bluebells under the beeches.png", 1080, 1350, PORTRAIT),
    "month-05": ("wisteria on the Walled Garden's south wall.png", 1080, 1350, PORTRAIT),
    "month-06": ("foxgloves at the edge of the wood.png", 1080, 1350, PORTRAIT),
    "month-07": ("lavender walk at midday.png", 1080, 1350, PORTRAIT),
    "month-08": ("water lilies open on the middle pond.png", 1080, 1350, PORTRAIT),
    "month-09": ("asters with bees, Walled Garden borders.png", 1080, 1350, PORTRAIT),
    "month-10": ("red maples over Fern Gully.png", 1080, 1350, PORTRAIT),
    "month-11": ("moss on the north wall after rain.png", 1080, 1350, PORTRAIT),
    "month-12": ("frosted seedheads at sunrise.png", 1080, 1350, PORTRAIT),
    "visit-gate": ("the east gate.png", 1080, 1350, PORTRAIT),
    "member-meadow": ("Mist over Long Meadow.png", 1080, 1350, PORTRAIT),
    "member-card": ("member-card-generated.png", 640, 640, (480, 640)),
    "journal-hands-moss": ("gardener's hands on a mossy stone.png", 1800, 1200, (720, 1200, 1800)),
    "journal-snowdrops": ("Planting 4,000 snowdrops in one weekend.png", 480, 480, (240, 480)),
    "journal-ice-lilies": ("The pond lilies are resting, and so are we.png", 480, 480, (240, 480)),
    "north-wall": ("the north wall (full screen).png", 2400, None, (800, 1280, 1800, 2400)),
    "grounds-map": ("illustrated map.png", 1600, 1280, (720, 1080, 1600)),
}


def ratio_crop(im, box, r):
    x0, y0, x1, y1 = box; w, h = x1 - x0, y1 - y0
    if w / h > r: nw = round(h * r); x0 += (w - nw) // 2; x1 = x0 + nw
    else: nh = round(w / r); y0 += (h - nh) // 2; y1 = y0 + nh
    return im.crop((x0, y0, x1, y1))


def master(src, slot):
    """The slot's picture at its largest size, cropped exactly as before."""
    name, w, h, _ = SLOTS[slot]
    im = Image.open(os.path.join(src, name)).convert("RGB"); W, H = im.size
    if slot == "grounds-map":  # trim the paper margin around the drawing
        im = im.crop((140, 110, 140 + 1975, 110 + 1580))
    elif h is None:  # full-width: keep the whole picture above the band
        im = im.crop((0, 0, W, H - BAND)); h = round(w * (H - BAND) / W)
    else:
        im = ratio_crop(im, (0, 0, W, H - BAND), w / h)
    return im.resize((w, h), Image.LANCZOS)


def _box(a, k=8):  # mean over k x k windows (summed-area table)
    s = np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    return (s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]) / (k * k)


def lum(im):
    return np.asarray(im.convert("L"), dtype=np.float64)


def ssim(a, b):
    mx, my = _box(a), _box(b)
    vx, vy, cv = _box(a * a) - mx * mx, _box(b * b) - my * my, _box(a * b) - mx * my
    return float((((2 * mx * my + 6.5025) * (2 * cv + 58.5225)) / ((mx * mx + my * my + 6.5025) * (vx + vy + 58.5225))).mean())


def encode(im, ext, q):
    buf = io.BytesIO()
    im.save(buf, "AVIF" if ext == "avif" else "WEBP", **(dict(quality=q, speed=3) if ext == "avif" else dict(quality=q, method=6)))
    return buf.getvalue()


def best(im, ext, target=TARGET):
    """The smallest encode that scores at least `target` (or the top quality if none does)."""
    ref = lum(im)
    for q in QUALITY[ext]:
        data = encode(im, ext, q)
        s = ssim(ref, lum(Image.open(io.BytesIO(data))))
        if s >= target: break
    return data, q, s


def job(args):
    src, slot, width, ext, force = args
    path = os.path.join(OUT, f"{slot}-{width}.{ext}")
    if os.path.exists(path) and not force: return f"{slot}-{width}.{ext} kept"
    im = master(src, slot)
    if width != im.width: im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    data, q, s = best(im, ext)
    with open(path, "wb") as f: f.write(data)
    return f"{slot}-{width}.{ext} {im.size} q{q} ssim {s:.3f} {len(data) // 1024} KB"


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    src, slots = args[0], args[1:] or list(SLOTS)
    jobs = [(src, s, w, ext, force) for s in slots for w in SLOTS[s][3] for ext in ("avif", "webp")]
    with ProcessPoolExecutor() as pool:
        for line in pool.map(job, jobs): print(line, flush=True)
