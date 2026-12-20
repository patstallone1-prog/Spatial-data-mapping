# Kerbside: San Francisco's Marina

San Francisco's Marina district, street by street, built from open city data: roads, kerbs and
road paint, every building with its windows and furnished rooms behind them, street trees and
lamps, and the bay with waves you can swim in.

## Install

1. Add the plugin to a project (Fab: **Install to Engine**, then enable **Kerbside** in
   Edit > Plugins, or copy this folder into the project's `Plugins` folder).
2. Open the project. Kerbside asks whether to install the Marina; or choose
   **Kerbside > Install the Marina…** from the main menu.
3. The first time, Kerbside sets the project up (ground virtual texturing, Lumen, MegaLights, its
   game mode and keys) and asks you to restart the editor. Do; the install carries on by itself.
4. It downloads the Marina (about 2 GB, every file checked), builds it into a new map
   (`/Game/KerbsideRuntime/Maps/City_marina_<version>`) and opens it. Press **Play**.

Your other maps are never changed. **Kerbside > Check for a newer Marina** installs a newer one
as a new map beside the old.

## Controls

W A S D or the arrow keys walk, the mouse looks. In water you swim: look down to dive, up to come
back to the surface. V switches to a view over the shoulder; K and J change the weather and the
wind.

## Needs

Unreal Engine 5.8, about 6 GB free disk (the download and the built map), an internet
connection for the install. The Water plugin draws the bay; without it you can still swim.

## Data

See CREDITS.md: OpenStreetMap contributors (ODbL), DataSF, USGS and NOAA (public domain),
Mapillary contributors (CC BY-SA 4.0), and the model collections' own credits.
