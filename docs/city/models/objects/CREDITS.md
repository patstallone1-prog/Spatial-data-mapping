# Object models: credits

Most models here come from the user's object lab and the store imports; each one's provider,
source and licence is in `docs/city/objects.json` (`assets`, `credits`, `attributions`).
The plate and the bowl were added on 2026-11-28 by `scripts/build_city_tableware.mjs`
(free downloads from CGTrader, no payment, read and checked before use):

| file | model | author | source | licence (as the page states it) |
|---|---|---|---|---|
| `ware-plate.glb` | Gibson Ceramic Dinnerware - Plate Set (CGTrader item 5524003; the small plate, its textures) | STOLAS | https://www.cgtrader.com/free-3d-models/household/kitchenware/gibson-ceramic-dinnerware-plate-set | "Royalty Free License (no AI)": CGTrader Royalty Free License, free; may be used in a product, not resold as a model, not used to train AI |
| `ware-bowl.glb` | Free Ceramic Bowl (CGTrader item 3249636) | ohsoorange10 | https://www.cgtrader.com/free-3d-models/interior/kitchen/free-ceramic-bowl | "Custom License" with the author's terms "CC0." (public domain) |

What was done to them: resized to a 27 cm dinner plate and a 16 cm bowl, stood on their feet at
the origin, re-coloured as a white glaze, the plate's 4096 px textures cut to 512 px (colour)
and 1024 px (normal) WebP, the bowl's 32 256 faces cut to 2 580, and two lower tiers made by
simplification (meshopt). Sizes and faces per tier are in `docs/83-assets.md`.
