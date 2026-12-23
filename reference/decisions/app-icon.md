# MK-TODO app icon

**Selected December 22, 2026 · MK monogram with the Afterglow asterisk**

![The silver MK monogram with a six-color asterisk above the valley of the M](../../public/icons/mk-todo-192.png)

The initials make the icon personal. The asterisk comes from the MK-TODO wordmark. Its six folded arms carry the warm colors of the [Sunset priority](./task-fun.md). Placing the light behind the asterisk keeps the bottom of the tile dark and the letters easy to read.

## Revisit the design

- [Original twelve concepts](./app-icon-studies.html) — compare 11 Monogram with 03 Afterglow to see the two starting points.
- [Editable monogram prototype](./app-icon.html) — opens with the approved settings saved in 01 Superscript. Drag the star or use the arrow keys to reposition it. Reset restores the current preset. Both prototypes work offline.

The selected design centers MK at 70% of the tile width. The asterisk spans 22% of the tile height and sits at (48, 27) on the 128 × 128 grid, just above the valley of the M. Glow is 100% with the asterisk as the light source. The favicon selection is **Both**.

## Production assets

The [master SVG](../../src/app/icon.svg) defines the artwork. The [header wordmark](../../src/components/TopBar.tsx) pairs purple MK- and white TODO with the same six folded arms and a small warm glow. The superscript is decorative so screen readers read only MK-TODO.

| Surface | Artwork |
| --- | --- |
| Browser tabs | The master SVG and a [multi-size ICO](../../src/app/favicon.ico) at 16, 32, 48 and 64 px. At 16 px the star keeps its six colors and drops the fold shading and tile rim. |
| Apple home screen | [180 px PNG](../../src/app/apple-icon.png) with a square, opaque background so the system can round the corners. |
| Installed web app | [192 px](../../public/icons/mk-todo-192.png) and [512 px](../../public/icons/mk-todo-512.png) PNGs preserve the rounded tile. |
| Maskable launcher icon | [512 px PNG](../../public/icons/mk-todo-maskable.png) with a full background. Scale the letters and star together to 90% around the center and move the glow with them to keep the mark clear of circular crops. |

When changing the artwork, regenerate the raster files and check the [manifest](../../src/app/manifest.webmanifest) alongside the browser and Apple icons.
