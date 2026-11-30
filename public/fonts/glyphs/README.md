# Map glyphs

Signed-distance-field glyph ranges (`{fontstack}/{start}-{end}.pbf`) for the
public map's labels, built with `fontnik` from **Tajawal** 500 / 700
(SIL Open Font License 1.1, see `OFL-Tajawal.txt`; source:
`@fontsource/tajawal` 5.3.0, arabic + latin subsets merged per range).

- `Tajawal Medium` — town and road labels
- `Tajawal Bold` — area names, route numbers, counts

The Arabic presentation forms (U+FB50–FDFF, U+FE70–FEFF) are included: the
MapLibre RTL text plugin shapes Arabic into them.

The fontsource Arabic subset maps only part of the presentation forms in its
cmap (the rest are reached through GSUB), so before building the ranges the
missing isolated / initial / medial / final forms and the lam-alef ligatures
(U+FE70–FEFC) were mapped to the glyphs HarfBuzz picks for each letter in that
position. Without that step some Arabic names lose letters on the map.
