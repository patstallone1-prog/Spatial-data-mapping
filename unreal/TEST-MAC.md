# Testing on Laurence's MacBook (Unreal installed on the Mac itself)

The development Mac keeps its engine on the HP drive. Laurence's MacBook has Unreal installed by
the Epic Games Launcher (`/Users/Shared/Epic Games/UE_5.x`), which the tools now find by
themselves (`tools/unreal/engine_paths.py`), so it is the machine to test the newest engine on.
Everything below is done **on Laurence's MacBook**, in Terminal, unless it says otherwise.

## Once

1. **Unreal 5.8.** Epic Games Launcher > Unreal Engine > Library. If the newest installed is
   older than 5.8, press **+** next to *Engine Versions*, pick 5.8, **Install**. (Kerbside is
   written for 5.8; Fab builds it for each version you list.)
2. **Xcode.** App Store > Xcode > Get. Open it once and accept the licence, then:

       sudo xcode-select -s /Applications/Xcode.app

3. **The project.** If `~/Documents/Unreal Projects/Kerbside/Kerbside.uproject` does not exist:
   Epic Games Launcher > Unreal Engine 5.8 > **Launch** > Games > **Blank** > Blueprint, no
   starter content > Project location `~/Documents/Unreal Projects`, name `Kerbside` > Create.
   Close the editor once it opens.
4. **Kerbside's code** (the repository is public; only the newest commit, not its 2 GB history):

       git clone --depth 1 --branch main https://github.com/patstallone1-prog/Spatial-data-mapping.git ~/Kerbside
       cd ~/Kerbside

5. **The cars** (both free; the importer finds them, and there is no traffic without them):
   * **City Sample Vehicles**: in a browser, fab.com > search "City Sample Vehicles" (by Epic
     Games) > **Add to My Library** (free). Then in the Epic Games Launcher > Fab Library >
     City Sample Vehicles > **Add to Project** > Kerbside (5.8). It is about 6 GB.
   * **The orange sports car**: open the Kerbside project, Content Browser > **Add** > **Add
     Feature or Content Pack** > Blueprint > **Vehicle** > Add to Project. Close the editor.
6. **Check** that all three are found:

       python3 tools/unreal/engine_paths.py

   It prints the engine, Xcode and the project. Anything NOT FOUND: fix that step first.

## Test it the way someone installing from Fab would

1. Make the plugin and put it in the project:

       python3 tools/unreal/package_plugin.py
       mkdir -p ~/Documents/Unreal\ Projects/Kerbside/Plugins
       rm -rf ~/Documents/Unreal\ Projects/Kerbside/Plugins/Kerbside
       cp -R build/fab/Kerbside ~/Documents/Unreal\ Projects/Kerbside/Plugins/Kerbside

2. Build it (a few minutes; it finds the engine, Xcode and the project itself):

       python3 tools/unreal/build_macos.py

   If it fails, send the last 40 lines of its output.
3. Open the project (double-click `Kerbside.uproject`). Kerbside asks to install the Marina:
   **Yes**. It sets the project up and asks for a restart: quit Unreal, open the project again.
   The download (about 2 GB) and the build carry on by themselves, with a progress bar; the
   build takes a while. When it says the Marina is installed, press **Play**.
4. Look at, and tell me what is wrong with:
   * **Chestnut and Fillmore**: one island in the crossing, the parking strip ending short of it.
   * **Bins**: green, blue and black carts at the kerb, the city's litter cans on corners.
   * **Windows**: houses and shops show furnished rooms behind the glass.
   * **The bay**: waves moving, the sky and the houses reflected in the water.
   * **Swimming**: walk into the water at the Marina Green or the harbour. You swim once you are
     about waist deep; look down and press W to dive. Under water the view turns murky green
     and the light falls off; look up and press W to surface; swim to the shore and walk out.
   * **Night**: press K for other weather, and check the street lamps come on at dusk.
   * **Traffic**: cars driving on the right along the streets round you, in many colours, their
     wheels turning and bouncing over the road; nothing driving through you (they stop).
     Walk up to one and press **E** to get in: W/S (or arrows) to drive and brake (S held at a
     stop reverses), A/D to steer, Space the handbrake. Drive into a wall and look at the
     dented panels. **E** again gets you out at the driver's door. Tell me which cars came out
     the wrong kind (a van driving as a sedan): `Saved/KerbsideCars/kinds.json` lists them.
5. Send me `~/Documents/Unreal Projects/Kerbside/Saved/KerbsideValidation/import.json` (it
   counts what was imported, including `room_meshes`, `water` and `traffic`) and the Output Log if anything
   failed (Window > Output Log > right-click > Save).

## Or as a developer (repository scripts, no plugin)

Use one way or the other in a project, not both: both carry the `KerbsideWorld` module.

    python3 tools/unreal/install_runtime.py ~/Documents/Unreal\ Projects/Kerbside/Kerbside.uproject
    python3 tools/unreal/build_macos.py

Then in the editor, Tools > Execute Python Script > `tools/unreal/setup_world.py` (it downloads
the published Marina when no `KERBSIDE_TILE_MANIFEST` is set).
