"""Build the hero pictures' AVIF copies (assets/bare.avif, mossy.avif and the night pair).

usage: python3 tools/make-hero.py <folder with the hero originals>

The originals are Đạt's four uploads (day bare/mossy, night bare/mossy), cropped to 2752x1340 to lose the watermark
band, exactly as the WebP copies were made. Each AVIF is encoded at the lowest quality whose SSIM against the
original is at least the WebP's own score, so the AVIF is never softer than the WebP it replaces, only smaller.
The masks are data, not pictures: they stay lossless WebP.

needs: pip install pillow numpy (Pillow 11.3+ reads and writes AVIF)
"""
import io, os, sys, importlib.util
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")
spec = importlib.util.spec_from_file_location("mp", os.path.join(HERE, "make-photos.py"))
mp = importlib.util.module_from_spec(spec); spec.loader.exec_module(mp)

# output name: original upload (file names as they sit in the project's uploads folder)
HERO = {
    "bare": "1074aa39-2d4d-4af3-a125-3477779a5fec",
    "mossy": "67baff3c-7786-4b31-8443-723aa5d3d6d4",
    "night-bare": "05e024dd-3ec8-4d83-a320-bafa7044fa30",
    "night-mossy": "e9d6e99b-e1e5-4691-8df9-56d30831976a",
}

if __name__ == "__main__":
    src = sys.argv[1]
    for name, upload in HERO.items():
        im = Image.open(os.path.join(src, upload)).convert("RGB").crop((0, 0, 2752, 1340))
        ref = mp.lum(im)
        webp = os.path.join(ASSETS, name + ".webp")
        bar = mp.ssim(ref, mp.lum(Image.open(webp)))
        for q in range(54, 95, 2):
            data = mp.encode(im, "avif", q)
            s = mp.ssim(ref, mp.lum(Image.open(io.BytesIO(data))))
            if s >= bar: break
        with open(os.path.join(ASSETS, name + ".avif"), "wb") as f: f.write(data)
        print(f"{name}.avif q{q} ssim {s:.4f} (webp {bar:.4f}) {len(data) // 1024} KB, webp {os.path.getsize(webp) // 1024} KB")
