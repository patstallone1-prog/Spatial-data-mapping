# Listing Kerbside on Fab

The goal: someone searches Fab (inside Unreal, or fab.com) for San Francisco, sees Kerbside,
presses **Install to Engine**, enables it, and the Marina installs itself.

## What is ready

* `python3 tools/unreal/package_plugin.py --zip` makes `build/fab/Kerbside-1.0.0-UE5.8.zip`:
  one plugin in Fab's layout (Config, Content, Resources, Source, `Kerbside.uplugin`), every
  source file headed `// Copyright 2026 <publisher>. All Rights Reserved.`, Python only under
  `Content/Python`, README.md and CREDITS.md included (Config/FilterPlugin.ini).
* The plugin is small (about 150 KB). The world (about 2 GB) is downloaded from Kerbside's store
  on **Install the Marina**, every file checked against its published hash; Fab's own size limit
  (15 GB) is not the reason, keeping one world for the plugin and the app is.
* Traffic is Chaos vehicles from **City Sample Vehicles** (free on Fab, Epic's) and the
  Vehicle template's sports car. Neither is in the plugin -- their licence is Epic's, for
  Unreal projects -- so the listing says: *"Traffic: add City Sample Vehicles (free, Fab) and the
  Vehicle content pack to your project; without them the city has no cars."* The plugin needs
  the engine's own ChaosVehiclesPlugin, listed in its descriptor.
* Fab compiles the plugin itself for each engine version you tick, and returns it to draft with
  a log if a build fails. Test on Laurence's MacBook first (TEST-MAC.md).

## What only you can do

1. **A Fab publisher account** (any computer, in a browser): fab.com > Sell on Fab, signed in with
   the Epic account Kerbside should be published under. Fill in the publisher name (it goes in
   the copyright line: `package_plugin.py --publisher "<name>"`) and, for a paid listing, the
   payout and tax forms.
2. **Decide the licence and the price**, with the data's terms in mind (CREDITS.md):
   * OpenStreetMap data is ODbL: a world made from it must say "© OpenStreetMap contributors",
     and if the data itself can be taken back out of it (a building's outline from its mesh),
     that extracted database must stay open under the ODbL.
   * Mapillary photographs are CC BY-SA 4.0 (credit, share-alike) and were read for storefronts.
   * Models are CC0 or CC-BY-4.0 (credit given in CREDITS.md); no cars and no CGTrader models
     are in the world.
   A free listing that credits these sources is the simple path; check a paid or
   closed-licence listing with someone who can give legal advice first.
3. **Pictures**: Fab asks for a thumbnail and gallery images. Take them in Unreal on Laurence's
   MacBook once the Marina is installed (street level, the bay, a shop through its window), and
   replace `Resources/Icon128.png` (a plain placeholder) with a real 128 x 128 icon.
4. **Upload**: Fab > Publisher Portal > New product > *Code Plugin* (Unreal Engine), engine
   versions 5.8, platforms Mac and Windows, upload the zip, paste the description from
   `Kerbside.uplugin` and README.md, add the pictures, submit for review.
5. After it is approved, put the listing's address in `package_plugin.py` (`MarketplaceURL`)
   so the plugin links back to it.
