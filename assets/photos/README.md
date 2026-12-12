# Photos

The finished section photos, generated from the project's image prompt list on 2026-11-27. Each one is here at two to four widths (`month-01-480`, `month-01-720`, `month-01-1080` ...), and each width twice: an AVIF, which most browsers load, and a WebP for browsers that cannot read AVIF. The page lists them in a `<picture>` srcset and passes the frame's measured width as `sizes`, so each visitor downloads one file, the smallest that is still sharp on their screen.

`tools/make-photos.py` builds them from the original PNGs: it crops off the generator's sparkle mark in the bottom-right corner, cuts each photo to its slot's shape, and writes each width at the lowest quality that still scores SSIM 0.96 against the original (smooth pictures stay small, detailed ones get more). The largest width is what a sharp (2x) screen needs for that slot at its biggest. To replace a photo, put the new original in a folder, point the script at it (`python3 tools/make-photos.py <folder> month-05 --force`), and give the slot a new name if returning visitors should see it at once (browsers keep pictures for a while). The widths of each slot are listed in `PHOTOS` in `assets/site.js` and must match the script's.

| Slot | Where it shows | Widths |
|---|---|---|
| `month-01` … `month-12` | Seasons, the arched picture beside the month list | 480, 720, 1080 (4:5) |
| `grounds-map` | The grounds map. Area labels and the walking routes are drawn over it in the browser; their positions are in `index.html` (`.pin` and `data-pd`) | 720, 1080, 1600 (5:4) |
| `north-wall` | The full-screen interlude | 800, 1280, 1800, 2400 |
| `visit-gate` | Visit, the arched picture between the four figures | 480, 720, 1080 (4:5) |
| `member-meadow` | Membership, the tall arched picture | 480, 720, 1080 (4:5) |
| `member-card` | Membership, the small square | 480, 640 (square) |
| `journal-hands-moss` | Journal, the lead story | 720, 1200, 1800 (3:2) |
| `journal-snowdrops`, `journal-ice-lilies` | Journal, the two smaller stories | 240, 480 (square) |

A slot whose name is not in `PHOTOS` falls back to a stand-in from `assets/stand/`.

The arched slots (months, gate, meadow) cut off the top corners, so keep the subject in the middle and lower part of the frame.
