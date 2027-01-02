"""Select tests that exercise a change, without importing application code or running tests.

Python imports, local JavaScript imports and literal file references form a reverse
source graph. Small explicit ownership rules cover generated files and dynamic loading.
There is no unrelated-code fallback to the full suite: uncovered executable changes fail.
"""

from __future__ import annotations

import argparse
import ast
import fnmatch
import json
import os
import re
import subprocess
import sys
from collections import defaultdict, deque
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
AUDIT_TEST = "tests/test_width_vs_kerb.py"
CODE = {".py", ".mjs", ".js", ".cpp", ".h", ".cs"}


def _glob_regex(pattern: str) -> re.Pattern[str]:
    """A ruff `include` glob as a regex: `**` spans directories (none included), `*` does not."""
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif pattern.startswith("**", i):
            out, i = out + ".*", i + 2
        elif pattern[i] == "*":
            out, i = out + "[^/]*", i + 1
        elif pattern[i] == "?":
            out, i = out + "[^/]", i + 1
        else:
            out, i = out + re.escape(pattern[i]), i + 1
    return re.compile(out + r"\Z")


def _lint_scope() -> list[re.Pattern[str]]:
    """The lint scope, read from the one place it is configured: pyproject's [tool.ruff]."""
    import tomllib

    config = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    return [_glob_regex(glob) for glob in config["tool"]["ruff"]["include"]]


LINT_SCOPE = _lint_scope()


def lint_owned(path: str) -> bool:
    return any(pattern.match(path) for pattern in LINT_SCOPE)


RULES = [
    # The people's script and its voices: built from tools/npc-voices into docs/city.
    (["tools/npc-voices/**"], ["tests/npc_script.test.mjs"]),
    # The captured moves packed for Unreal: takes found, looked at and measured by hand, touching by the test.
    (["tools/moves/**"], ["tests/test_fight_touch.py"]),
    # The near grass's sheet and the walls' weather and scans, and the sheets that show them.
    (["tools/materials/grass_tufts.py", "docs/textures/grass/**", "docs/grass-sheet.html"], ["tests/test_connector_grass_locomotion.py", "tests/test_unreal_grass.py"]),
    (["tools/materials/wall_weather.py", "docs/textures/walls/**", "docs/building-sandbox.html"], ["tests/wall_relief.test.mjs"]),
    # Tools run by hand, which their tests run as programs: no import names them.
    (["tools/spawn-kit/trade*.mjs", "tools/city/name_kinds.mjs", "tools/dev/build_store_pieces.mjs", "tools/dev/draw_store.mjs",
      "tools/dev/store_*.mjs", "scripts/officer_senses.mjs"], ["tests/test_offline_tools.py"]),
    (["tools/build_city_interior_envelopes.mjs"], ["tests/city_interior_server.test.mjs"]),
    # The street trees' offline build, from the Quixel files kept outside the repository (docs/189).
    (["tools/quixel_trees/**"], ["tests/test_quixel_trees.py", "tests/megascans_trees.test.mjs"]),
    # What the buildings hide, checked on the real page; the freeze report and Unreal's daylight.
    (["tools/dev/sight_check.js"], ["tests/sight.test.mjs"]),
    (["tools/dev/stall_guard.mjs", "tools/dev/heavy_lock.mjs"], ["tests/stall_guard.test.mjs"]),
    (["tools/unreal/freezes.py", "tools/unreal/freeze_walk.txt", "tools/unreal/install_runtime.py",
      "tools/unreal/streaming_setup.py", "tools/unreal/build_hlods.py",
      "unreal/Plugins/KerbsideWorld/Source/**", "docs/day-look.mjs", "docs/city/clock.mjs"],
     ["tests/test_unreal_even_frames.py"]),
    # Checks run by hand on the real page: the rooms' trim, the walk through a door.
    (["tools/dev/room-trim/**"], ["tests/room_trim.test.mjs"]),
    (["tools/dev/door_walk_check.js"], ["tests/through_door.test.mjs"]),
    # Unreal kept up to date with main: the update pass, its batch export, its installer, and the
    # engine finder they share.
    (
        ["tools/unreal/auto_update.py", "tools/unreal/export_world.py",
         "tools/unreal/install_auto_update.py", "tools/unreal/engine_paths.py"],
        ["tests/test_unreal_auto_update.py", "tests/test_unreal_one_click.py"],
    ),
    # The whole city in Unreal: the phased import, its surfaces and pictures, the walker's keys.
    (
        ["tools/unreal/import_world.py", "tools/unreal/surfaces_setup.py", "tools/unreal/unpack_models.mjs",
         "tools/unreal/setup_world.py", "tools/unreal/ground_setup.py", "tools/unreal/export_tiles.mjs",
         "tools/unreal/package_plugin.py", "unreal/Plugins/KerbsideWorld/Source/**"],
        ["tests/test_unreal_full_world.py", "tests/test_unreal_one_click.py", "tests/test_unreal_city_life.py"],
    ),
    # What the surfaces are made of in Unreal, and the streets' lines laid as splines.
    (
        ["tools/unreal/skins.py", "tools/unreal/skin_table.*", "tools/unreal/refresh_looks.py", "tools/unreal/rekind_sods.py", "tools/unreal/check_shaders.py", "docs/textures/walls/**", "tools/unreal/material_flags.py", "tools/unreal/relief_pictures.mjs", "tools/unreal/textures/**",
         "tools/unreal/surfaces_setup.py", "tools/unreal/ground_setup.py", "tools/unreal/street_lines*", "tools/unreal/export_tiles.mjs",
         "tools/unreal/pavement_seams.mjs", "tools/unreal/unpack_models.mjs",
         "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/*/KerbsideStreetLines.*"],
        ["tests/test_unreal_skins.py", "tests/test_unreal_refresh.py", "tests/test_unreal_full_world.py", "tests/unreal_street_lines.test.mjs",
         "tests/unreal_pavement_seams.test.mjs", "tests/test_unreal_live_city.py"],
    ),
    # Unreal's water and shore, its people, and the app it is packed into.
    (
        ["tools/unreal/water_setup.py", "tools/unreal/water_outlines.mjs", "tools/unreal/people_setup.py",
         "tools/unreal/live_city_setup.py", "tools/unreal/build_crowd_outfits.mjs", "tools/unreal/package_app.py"],
        ["tests/test_unreal_full_world.py", "tests/test_unreal_live_city.py", "tests/test_unreal_package_app.py",
         "tests/unreal_water.test.mjs"],
    ),
    (["tools/dev/wall_audit/**"], ["tests/wall_audit.test.mjs"]),
    (
        ["tools/ci/**", ".github/workflows/**"],
        ["tests/test_ci_selection.py", "tests/test_ci_workflows.py"],
    ),
    # The street trees and the pavement's squares, on their way to Unreal (docs/189, docs/190).
    (["tools/unreal/quixel_*", "tools/unreal/world_points.mjs", "docs/megascans-trees.mjs", "tools/unreal/check_shaders.py"], ["tests/test_unreal_quixel_trees.py", "tests/unreal_quixel_trees.test.mjs"]),
    (["tools/unreal/pavement_holes.py", "tools/unreal/recut_squares.mjs", "tools/unreal/pavement_squares.mjs", "docs/walk-turns.mjs",
      "src/smc/renderer/page/module/02-reconstructed-world-objects.js"], ["tests/test_unreal_pavement_holes.py"]),
    (["tools/unreal/roof_lids.py", "src/smc/renderer/page/module/25-one-physical-visual-shell-shared.js", "docs/inferred-interiors/renderer.mjs"], ["tests/test_unreal_roof_lids.py"]),
    (["tools/unreal/city_edge.mjs", "tools/unreal/city-tiles.json", "tools/unreal/city-tiles-later.json", "tools/unreal/export_tiles.mjs"], ["tests/unreal_city_edge.test.mjs"]),
    # The ground kept out of the houses with rooms, and the trees' line along the kerb.
    (["tools/unreal/house_ground.mjs", "tools/unreal/house_floors.py", "tools/unreal/house-floors.json", "tools/unreal/export_tiles.mjs"], ["tests/unreal_house_ground.test.mjs", "tests/test_unreal_house_floors.py"]),
    (["tools/unreal/courts_up.py"], ["tests/test_courts_up.py"]),
    (["tests/car_contact/**", "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/*/KerbsideCarContact.*"], ["tests/test_unreal_car_contact.py"]),
    (["tools/unreal/kerbs_as_drawn.py"], ["tests/test_kerbs_as_drawn.py"]),
    # Nets on their bars, car parks' ways out, one pavement (docs/202).
    (["tools/unreal/ground_mend.mjs", "tools/unreal/check_mended.mjs", "tools/unreal/check_fences.mjs", "tools/unreal/check_layers.mjs", "tools/unreal/floors_over_line.mjs", "tools/unreal/recut_squares.mjs", "docs/fence-net.mjs"], ["tests/ground_mend.test.mjs", "tests/fence_net.test.mjs"]),
    (["docs/fence-net.mjs", "src/smc/renderer/page/module/17-*.js", "src/smc/renderer/page/module/23-*.js"], ["tests/fence_net.test.mjs", "tests/fences_at_doors.test.mjs"]),
    (["src/smc/renderer/page/module/13-*.js", "src/smc/renderer/page/module/19-*.js"], ["tests/lot_mouths.test.mjs"]),
    (["docs/property-fences.mjs", "src/smc/renderer/page/module/17-trees-a-trunk-limbs-and.js"], ["tests/court_gates.test.mjs"]),
    (["docs/sf-tree-placement.mjs", "src/smc/renderer/page/module/18-inside-the-parks-playgrounds-dog.js"], ["tests/tree_lines.test.mjs"]),
    (["tools/unreal/pavement_squares.mjs", "docs/walk-turns.mjs", "tools/unreal/export_tiles.mjs"], ["tests/unreal_pavement_squares.test.mjs", "tests/concrete_cracks.test.mjs"]),
    (
        ["tools/unreal/**", "unreal/**"],
        ["tests/test_unreal_runtime.py", "tests/test_unreal_characters.py"],
    ),
    (["src/smc/cloud/**", "cloud/**", ".github/workflows/cloud.yml"], ["tests/test_cloud_*.py"]),
    (
        ["docs/app-regions/**", "docs/app-model.html"],
        ["tests/test_home_lobby.py", "tests/test_tunnel_app_release.py"],
    ),
    (["docs/vendor/three-0.160.0/**"], ["tests/test_renderer_boot.py"]),
    # Jolt (docs/148): the solver the moving-body ring, standing and stacking are run through.
    (["docs/vendor/jolt-physics-*/**"], ["tests/physics_ring.test.mjs", "tests/city_stand_ring.test.mjs", "tests/city_stand_play.test.mjs"]),
    # the storefront lab is its own package with its own suite; one repo test runs it
    (["storefronts-lab/**"], ["tests/test_storefronts_lab.py"]),
    # the mechanics holdout is run by hand (docs/62); a change to it runs the calibration suite
    (["tests/mechanics_holdout.mjs"], ["tests/mechanics.test.mjs"]),
    # run in Blender, not importable here: the moves it writes are what the test reads
    (["tools/avatars/build_moves.py", "tools/avatars/thin_moves.py", "docs/city/models/moves/**", "docs/city/moves-sheet.html"], ["tests/test_moves_library.py"]),
    # Kimodo's variations (docs/85): the batch talks to a web demo and the build runs in Blender;
    # the spec, the prep's maths and the published takes are what the test reads
    (["tools/avatars/kimodo_*.py", "tools/avatars/build_kimodo_moves.py", "tools/avatars/add_crowd_takes.py", "tools/avatars/soma77_tpose.json", "docs/city/models/moves/variants/**"], ["tests/test_kimodo_variants.py"]),
    # Basketball (docs/180): the captures are fetched and cut by hand; the games the tests play read
    # what is written. The sheet is a page of its own.
    (["tools/basketball/*.py", "docs/city/models/hoops/**", "docs/hoops-sheet.html", "docs/textures/court/**", "tools/materials/court_surface.py"], ["tests/hoops_play.test.mjs", "tests/hoops_rules.test.mjs"]),
    # Poly Haven's near photographs and park models (docs/86): the Blender scripts cannot be imported
    # by a test (bpy); what they write is checked.
    (["tools/materials/*.py", "docs/textures/near/**", "docs/city/models/street/**"], ["tests/test_polyhaven_surfaces.py"]),
    # The interiors' library (docs/90): its builder fetches from Objaverse and its Kiln programs run
    # in Kiln; the manifest they publish, and that every program made its asset, are what is checked.
    (["tools/interiors/**", "docs/interior-assets/library.json"], ["tests/test_interior_dressing.py"]),
    # The City's block fingerprints (docs/95): the tool writes docs/city/blocks.json from the
    # server's record; the record it writes is what the test reads.
    (["tools/build_city_blocks.mjs"], ["tests/city_blocks.test.mjs"]),
    (["scripts/build_atms.py", "docs/city/atms.json", "docs/city/sf-map.json"], ["tests/test_atms_build.py", "tests/city_atms.test.mjs"]),
    # The people's engine in its fifteen situations (docs/106): the runner prints the table the
    # record quotes; the scenarios it runs are what the stress test runs.
    (["tools/dev/npc_stress.mjs", "tests/fixtures/npc_scenarios.mjs"], ["tests/city_npc_stress.test.mjs"]),
    (["tools/dev/street_probe/*"], ["tests/sidewalk_system.test.mjs"]),
    (["tools/dev/grass_tuner/*", "docs/grass-strands.mjs"], ["tests/test_grass_tuner.py", "tests/test_unreal_grass.py"]),
    (["tools/dev/sidewalk_tuner/*", "tools/unreal/ground_setup.py"], ["tests/test_sidewalk_tuner.py", "tests/sidewalk_look.test.mjs"]),
    (["tools/dev/island_audit/*"], ["tests/island_transfer.test.mjs"]),
    (["tools/dev/sidewalk_audit/*"], ["tests/sidewalk_gaps.test.mjs", "tests/sidewalk_corners.test.mjs", "tests/clean_sidewalks.test.mjs"]),
    (["tools/dev/lane_audit/*"], ["tests/lanes_islands.test.mjs"]),
    # The street corners' tools (docs/184): the page's corner code on flat ground, its roads, and what is counted on it.
    (["tools/dev/corner_trial.mjs", "tools/dev/trial_roads.mjs", "tools/dev/edge_audit.py"], ["tests/test_corner_trial.py"]),
    (["tools/dev/drawn_nav/*"], ["tests/city_drawn_nav.test.mjs"]),
    # The grip engine's stored wraps (docs/130): the tool writes docs/city/grips.json, the tests read it.
    (["tools/build_grip_data.mjs"], ["tests/city_grip_solve.test.mjs", "tests/city_grip.test.mjs"]),
    # The street data tools of docs/127-129: what they built is what the test reads.
    (["tools/build_turn_rules.py", "tools/build_sfmta_bikeways.py", "tools/dev/region_mirror.mjs"],
     ["tests/test_street_data_tools.py"]),
    # The home stills (docs/home-shots) and the tool that retakes them.
    (["tools/dev/home_shots/*"], ["tests/test_home_lobby.py"]),
    # The intro film Enter world plays (INTRO in docs/home-lobby.mjs).
    (["docs/intro/*"], ["tests/test_home_lobby.py"]),
    # The traffic audit (docs/117): the record it wrote, docs/traffic-audits, read back.
    (["tools/dev/traffic/*", "docs/traffic-audits/*"], ["tests/city_solid.test.mjs"]),
    # The owner's Spawn home furniture: the exporter and its glue piece, and the kit they write.
    (["tools/spawn-kit/home.mjs", "tools/spawn-kit/pieces/*"], ["tests/city_clean_spawn_1221.test.mjs", "tests/test_spawn_library.py"]),
    # Hero buildings (docs/162): the converter and the placer, what they wrote, and the list to come.
    (["tools/spawn-kit/landmark.mjs", "tools/spawn-kit/place_heroes.py", "docs/heroes.json", "docs/city/models/heroes/*", "data/heroes-to-come.json"],
     ["tests/hero_buildings.test.mjs", "tests/test_hero_buildings.py"]),
    # The live city for Unreal (docs/146): the sidecar runs the page's city in Node, the plugin's C++
    # and the editor script that sets it up are read as text or with a stand-in for ``unreal``.
    (["server/live/**", "tools/unreal/live_models.json"], ["tests/live_city_sidecar.test.mjs", "tests/live_city_ground.test.mjs", "tests/test_unreal_live_city.py"]),
    (["tools/unreal/street_mends.py", "tools/unreal/leaves_model.py", "tools/unreal/leaves_plan.py", "tools/unreal/mend_streets.py", "unreal/assets/leaves/*"], ["tests/test_street_mends.py"]),
    # The crossings' stripes as painted, and the sidewalks between them (docs/222): the tools, what they wrote, who reads it.
    (["tools/unreal/stripes_as_drawn.py", "tools/unreal/block_walks.py", "tools/unreal/crossings_count.mjs", "server/live/stripes.*", "server/live/block-walks.*"],
     ["tests/live_stripes.test.mjs", "tests/test_stripes_as_drawn.py"]),
    (["tools/unreal/live_city_setup.py", "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/*/KerbsideLiveCity.*",
      "unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/KerbsideWorld.Build.cs"], ["tests/test_unreal_live_city.py"]),
]
#: Files a module reads by directory rather than by name: a change to one of them is a change to
#: each module named here, and selects those modules' consumers. The page's shell and module
#: parts are joined by smc.renderer.template (and tools/renderer-source.mjs for Node).
READ_BY_DIRECTORY = {
    "src/smc/renderer/page/": (
        "src/smc/renderer/template.py",
        "scripts/build_sf_corridor_3d.py",
        "tools/renderer-source.mjs",
    ),
}


def git(root: Path, *args: str) -> str:
    return subprocess.check_output(["git", "-C", str(root), *args], text=True)


def is_test(path: str) -> bool:
    p = PurePosixPath(path)
    return path.startswith("tests/") and (
        (p.name.startswith("test_") and p.suffix == ".py") or p.name.endswith(".test.mjs")
    )


def scope(path: str) -> str:
    p = PurePosixPath(path).parts
    if path.startswith("src/smc/"):
        return "smc." + p[2]
    if path.startswith("tools/unreal/") or path.startswith("unreal/"):
        return "unreal"
    if path.startswith("tools/ci/") or path.startswith(".github/"):
        return "ci"
    if path.startswith("docs/avatar") or path == "docs/home-lobby.mjs":
        return "avatars"
    if path.startswith("docs/") or path.startswith("scripts/build_sf_corridor"):
        return "viewer"
    return p[0] if len(p) > 1 else "shared"


class SourceGraph:
    def __init__(self, root: Path, paths: set[str], previous: dict[str, str] | None = None):
        self.root, self.paths, self.previous = root, paths, previous or {}
        self.reverse: dict[str, set[str]] = defaultdict(set)
        self.by_name: dict[str, set[str]] = defaultdict(set)
        self.modules: dict[str, str] = {}
        for p in paths:
            self.by_name[PurePosixPath(p).name].add(p)
            if p.endswith(".py"):
                mod = p.removeprefix("src/").removesuffix(".py").replace("/", ".")
                self.modules[mod.removesuffix(".__init__")] = p
        self.parse_errors: dict[str, str] = {}
        self.variables: dict[str, str] = {}

    def module(self, name: str, owner: str) -> set[str]:
        if name in self.modules:
            return {self.modules[name]}
        candidate = str(PurePosixPath(owner).parent / (name.replace(".", "/") + ".py"))
        if candidate in self.paths:
            return {candidate}
        # A missing dotted name is usually an imported function, not a script.
        if "." in name:
            return set()
        # Standalone scripts add their own directory to sys.path.
        candidates = self.by_name.get(name.rsplit(".", 1)[-1] + ".py", set())
        return set(candidates) if len(candidates) == 1 else set()

    def reference(self, value: str, owner: str) -> set[str]:
        if not value or len(value) > 400 or "\n" in value or "://" in value or "{" in value:
            return set()
        value = value.replace("\\", "/")
        candidates = {value, value.lstrip("./")}
        try:
            relative = os.path.normpath(str(PurePosixPath(owner).parent / value))
            candidates.add(relative)
        except ValueError:
            pass
        found = candidates & self.paths
        if found:
            return found
        suffix = value.lstrip("./")
        return {
            p
            for p in self.by_name.get(PurePosixPath(value).name, ())
            if p == suffix or p.endswith("/" + suffix)
        }

    def path_expr(self, node: ast.AST) -> str | None:
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return node.value
        if isinstance(node, ast.Name):
            if node.id in {"ROOT", "REPO", "REPO_ROOT", "PROJECT_ROOT"}:
                return ""
            return self.variables.get(node.id)
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
            a, b = self.path_expr(node.left), self.path_expr(node.right)
            if a is not None and b is not None:
                return str(PurePosixPath(a) / b)
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "Path"
            and node.args
        ):
            return self.path_expr(node.args[0])
        return None

    def dependencies(self, path: str, source: str) -> set[str]:
        deps: set[str] = set()
        if path.endswith(".py"):
            try:
                tree = ast.parse(source, filename=path)
            except SyntaxError as e:
                self.parse_errors[path] = str(e)
                return deps
            mod = path.removeprefix("src/").removesuffix(".py").replace("/", ".")
            package = (
                mod.removesuffix(".__init__")
                if mod.endswith(".__init__")
                else mod.rsplit(".", 1)[0]
            )
            self.variables = {}
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign):
                    value = self.path_expr(node.value)
                    if value is not None:
                        for target in node.targets:
                            if isinstance(target, ast.Name):
                                self.variables[target.id] = value
            literal_refs: set[str] = set()
            executed_refs: set[str] = set()
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for a in node.names:
                        deps |= self.module(a.name, path)
                elif isinstance(node, ast.ImportFrom):
                    name = node.module or ""
                    if node.level:
                        parts = package.split(".")
                        name = ".".join(
                            parts[: len(parts) - node.level + 1] + ([name] if name else [])
                        )
                    deps |= self.module(name, path)
                    for a in node.names:
                        deps |= self.module(name + "." + a.name, path)
                elif isinstance(node, ast.For) and isinstance(node.iter, (ast.Tuple, ast.List)):
                    if any(
                        isinstance(n, ast.Attribute)
                        and n.attr in {"read_text", "read_bytes", "open"}
                        for n in ast.walk(node)
                    ):
                        for value in node.iter.elts:
                            text = self.path_expr(value)
                            if text:
                                literal_refs |= self.reference(text, path)
                elif isinstance(node, ast.Call):
                    fn = (
                        node.func.id
                        if isinstance(node.func, ast.Name)
                        else node.func.attr
                        if isinstance(node.func, ast.Attribute)
                        else ""
                    )
                    if fn in {"run", "check_output", "Popen"} and any(
                        isinstance(n, ast.Constant) and n.value == "node"
                        for arg in node.args
                        for n in ast.walk(arg)
                    ):
                        for arg in node.args:
                            for n in ast.walk(arg):
                                value = self.path_expr(n)
                                if value:
                                    executed_refs |= self.reference(value, path)
                    if fn in {
                        "Path",
                        "open",
                        "run_path",
                        "spec_from_file_location",
                        "SourceFileLoader",
                    }:
                        for arg in node.args:
                            value = self.path_expr(arg)
                            if value:
                                literal_refs |= self.reference(value, path)
                elif isinstance(node, ast.BinOp):
                    value = self.path_expr(node)
                    if value and PurePosixPath(value).suffix:
                        literal_refs |= self.reference(value, path)
            # Copying a JS/HTML asset into a Python build output does not make every
            # geometry unit test a consumer of that asset's implementation. Its own
            # tests and real JS imports own that behavior. Python dynamic code/data
            # loads and test reads still propagate normally.
            deps |= executed_refs
            deps |= {
                p
                for p in literal_refs
                if path.startswith("tests/")
                or PurePosixPath(p).suffix not in {".mjs", ".js", ".html", ".css"}
            }
        else:
            for value in re.findall(r"(?:from\s*|import\s*)['\"]([^'\"]+)['\"]", source):
                if value.startswith("."):
                    deps |= self.reference(value, path)
            if path.endswith(".html"):
                for value in re.findall(
                    r"<(?:script|link)\b[^>]*(?:src|href)=[\"']([^\"']+)[\"']", source
                ):
                    deps |= self.reference(value, path)
            # JS tests also read fixtures/templates by literal path.
            for value in re.findall(
                r"['\"]([^'\"\n]{1,200}\.(?:py|mjs|js|html|json|yaml|yml))['\"]", source
            ):
                deps |= self.reference(value, path)
        return deps - {path}

    def build(self):
        for p in self.paths:
            if PurePosixPath(p).suffix not in {".py", ".mjs", ".js"}:
                continue
            file = self.root / p
            text = file.read_text(errors="replace") if file.is_file() else self.previous.get(p)
            if text is None:
                continue
            for dep in self.dependencies(p, text):
                self.reverse[dep].add(p)
        # Read only HTML pages actually consumed by tests, not every generated region.
        for p in sorted(self.paths):
            if p.endswith(".html") and self.reverse.get(p) and (self.root / p).is_file():
                text = (self.root / p).read_text(errors="replace")
                for dep in self.dependencies(p, text):
                    self.reverse[dep].add(p)
        return self

    def consumers(self, changed: str) -> set[str]:
        todo, found = deque([changed]), {changed}
        # Every pytest file consumes the nearest conftest, even without an import.
        if PurePosixPath(changed).name == "conftest.py":
            prefix = str(PurePosixPath(changed).parent) + "/"
            affected = {p for p in self.paths if is_test(p) and p.startswith(prefix)}
            found |= affected
            todo.extend(affected)
        while todo:
            p = todo.popleft()
            for consumer in self.reverse[p]:
                if consumer not in found:
                    found.add(consumer)
                    todo.append(consumer)
        return found


def select(root: Path, changed: list[str], paths: set[str], *, previous=None, full=False) -> dict:
    graph = SourceGraph(root, paths, previous).build()
    available = {p for p in paths if is_test(p) and (root / p).is_file()}
    reasons: dict[str, set[str]] = defaultdict(set)
    uncovered = []
    global_inputs = {"pyproject.toml", "pytest.ini", "setup.cfg", "setup.py", "requirements.txt"}
    for path in changed:
        chosen = graph.consumers(path) & available
        for prefix, readers in READ_BY_DIRECTORY.items():
            if path.startswith(prefix):
                for reader in readers:
                    chosen |= graph.consumers(reader) & available
        for prefixes, patterns in RULES:
            if any(fnmatch.fnmatchcase(path, prefix) for prefix in prefixes):
                chosen |= {
                    t for t in available if any(fnmatch.fnmatchcase(t, pat) for pat in patterns)
                }
        if path in global_inputs:
            chosen |= {t for t in available if t.endswith(".py")}
        if path in available:
            chosen.add(path)
        for t in chosen:
            reasons[t].add(path)
        if not chosen and PurePosixPath(path).suffix in CODE and (root / path).exists():
            uncovered.append(path)
    if full:
        for t in available:
            reasons[t].add("manual full suite")
        uncovered = []
    tests = sorted(reasons)
    groups: dict[str, list[str]] = defaultdict(list)
    for t in tests:
        names = sorted({scope(p) for p in reasons[t]})
        groups[" + ".join(names)].append(t)
    return {
        "schema": "kerbside.ci_test_plan/1",
        "changed": sorted(set(changed)),
        "full": full,
        "python": [t for t in tests if t.endswith(".py") and t != AUDIT_TEST],
        "node": [t for t in tests if t.endswith(".mjs")],
        "audit": AUDIT_TEST in tests,
        "visual_publish": "tests/test_visual_publish.py" in tests,
        "lint": sorted(p for p in changed if lint_owned(p) and (root / p).is_file()),
        "modules": dict(sorted(groups.items())),
        "reasons": {t: sorted(reasons[t]) for t in tests},
        "uncovered": sorted(uncovered),
        "syntax_errors": {p: e for p, e in graph.parse_errors.items() if p in changed},
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--base")
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--changed", nargs="*")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    root = args.root.resolve()
    paths = set(filter(None, git(root, "ls-files", "-z").split("\0")))
    previous = {}
    if args.changed is not None:
        changed = args.changed
    elif args.full:
        changed = []
    else:
        if not args.base or not re.fullmatch(r"[a-fA-F0-9]{40}", args.base):
            parser.error("a complete, immutable --base commit is required (or --changed / --full)")
        # Direct tree comparison works with shallow PR merge checkouts. Fetch only the base.
        try:
            git(root, "cat-file", "-e", args.base + "^{commit}")
        except subprocess.CalledProcessError:
            git(root, "fetch", "--no-tags", "--depth=1", "origin", args.base)
        changed = list(
            filter(
                None,
                git(root, "diff", "--no-renames", "--name-only", "-z", args.base, args.head).split(
                    "\0"
                ),
            )
        )
        old = set(filter(None, git(root, "ls-tree", "-rz", "--name-only", args.base).split("\0")))
        for p in old - paths:
            if PurePosixPath(p).suffix in {".py", ".mjs", ".js"}:
                previous[p] = git(root, "show", args.base + ":" + p)
        paths |= old
    paths |= {p for p in changed if (root / p).exists()}
    plan = select(root, changed, paths, previous=previous, full=args.full)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(plan, indent=2) + "\n")
    outputs = {
        "python": bool(plan["python"]),
        "node": bool(plan["node"]),
        "audit": plan["audit"],
        "lint": bool(plan["lint"]),
        "visual_publish": plan["visual_publish"],
    }
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.writelines(f"{k}={str(v).lower()}\n" for k, v in outputs.items())
    summary = (
        f"Selected {len(plan['python'])} Python files, {len(plan['node'])} Node files; "
        f"audit={plan['audit']}.\n"
    )
    summary += "\n".join(f"- {m}: {len(ts)} test files" for m, ts in plan["modules"].items()) + "\n"
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("### Changed-module test plan\n\n" + summary)
    if plan["uncovered"] or plan["syntax_errors"]:
        print(
            "Add test ownership for uncovered code: " + ", ".join(plan["uncovered"]),
            file=sys.stderr,
        )
        print(json.dumps(plan["syntax_errors"]), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
