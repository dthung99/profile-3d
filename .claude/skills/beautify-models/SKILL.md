---
name: beautify-models
description: Make one specific part of the 3D world look better — the thing just worked on, or the targets the user lists after the command (e.g. "/beautify-models library interior, street lamps"). Finds free low-poly models or builds better procedural ones, keeps it fast, checks it in the browser.
---

## Scope: only the target

- If the user listed targets after the command (`/beautify-models workshop exterior, the couch`), beautify **exactly those**.
- Otherwise beautify **only what was just worked on** in this conversation (the feature, house, room or model last built or changed). If that's unclear, ask which part.
- Don't touch anything else, even if it looks plain: mention it at the end as a suggestion instead.

Goal: a cute, cohesive, **stylized low-poly** world (KayKit/Kenney look: flat colors, chunky shapes, soft shadows). Every pass should leave the world visibly nicer **and** still ~60 fps.

## 1. Look before changing

- Start the dev server only if it's not already running (`pnpm dev`; check open ports / background tasks first).
- Open `http://localhost:<port>/?debug`. `window.game` is the GameContext:
  - teleport: `game.actor.get().teleport({x, y: 1, z}, yaw)`, then press Enter at a door to go in
  - camera: `game.camera.desiredRadius = 20; game.camera.camera.alpha = …; game.camera.camera.beta = 1.2`
  - perf: `game.engine.getFps()`, `game.scene.getActiveMeshes().length`, `game.scene.meshes.length`
- House doors come from `layout.ts` (houses alternate sides of the road, door ≈ 4.8 m toward the road from the house center). Screenshot **the target** from a couple of angles. Write down what looks flat, repeated or empty about it.

## 2. Where models come from

Only free, redistributable licenses (CC0 or MIT). Record every pack in `public/models/CREDITS.md`, copy its LICENSE file next to it, and mention it in the README's Credits.

- **KayKit** (CC0, by Kay Lousberg) — GitHub org `KayKit-Game-Assets`: City Builder Bits, Furniture Bits, Adventurers / Skeletons characters (rigged, ~76 animations), Medieval Hexagon, Restaurant, Halloween, Space Base, Dungeon. Fetch files with `gh api repos/<org>/<repo>/git/trees/main?recursive=1` and `raw.githubusercontent.com`.
- **Kenney** (CC0/MIT) — use the `KenneyNL` GitHub starter kits. kenney.nl itself blocks automated downloads (403): don't work around that; ask the user to download a pack if it's only on the site.
- Download into `$CLAUDE_JOB_DIR/tmp` (or another scratch dir), inspect, then copy only what's used into `public/models/<pack>/`.

Tools (dev dependencies, run from the repo root):

- `node scripts/models/inspect.mjs <file>...` — size, ground offset, meshes, animation names.
- `node scripts/models/trim.mjs in.glb out.glb --keep Idle,Walking_A --drop "Sword|Shield"` — keep only the animations used, drop held props, prune. A KayKit character goes from 3.6 MB to ~750 KB. Keep hats/capes/helmets: they're part of the look.
- `node scripts/models/optimize.mjs` — run after adding models: meshopt-compresses new ones in place (skips already-compressed files). The game decodes them.

## 3. Putting models in the scene

- Load once, spawn many: features `await ctx.models.load(...paths)` in `setup`, then `ctx.models.spawnSync(path, name, opts)` (or `Builder.model(...)` in the city).
- `SpawnOptions`: `height` / `width` / `depth` scale to fit (width + depth together stretch, for rugs), `yaw`, `parent`, `shadow`, `clone: true` for anything animated or recolored (default is cheap GPU instances).
- Models are normalized to bottom-center and get flat StandardMaterials (no PBR shine). Interior furniture: `Room.model(path, x, z, { solid: true, wall: 'back' })` adds a collider and fades with that wall.
- Characters: map sim states to clips in `PlayerView.ts` (`clipFor`); `fit` stretches a one-shot clip over the sim's duration. `?char=` picks another KayKit adventurer.

## 4. Procedural architecture (when no model fits)

Houses live in `src/features/city/houses.ts`: one function per style (studio, brick, workshop, library) chosen from what's inside. To make something new, copy that pattern:

- Helpers: `box`, `cyl`, `glow` (emissive), `prism` (convex outline extruded — gables, pediments, barn ends), `slab` (roof plane along an outline edge), `windowAt` (frame, bars, shutters, sills, lintels, flower boxes), `door`, `wallLantern`, `sides`, `solid` (collider for small things).
- Make each building readable at a glance: a distinct silhouette (roof shape, height, porch/columns/overhang), its own palette, 2–3 signature details (water tower, gear, dome, solar panels), lights by the door.
- Layering beats size: trim, sills, courses, planters, lamps, clutter in front.
- Keep the door at local x = 0 on the front and leave the path to it clear; sign 6.4 × 1.1 m somewhere on the front.

## 5. Performance rules

- Static city meshes are merged per material by `Builder.mergeStatic()` at the end of the build; same colors merge into one draw call, so reuse palette colors.
- Every hand-made mesh must have the same vertex attributes as boxes (positions, normals, **UVs**) or merging throws "Cannot merge vertex data…".
- Repeated glTF props use instances (the default). Don't `clone` unless needed.
- Small decoration: `cast: false`. Skinned meshes: `alwaysSelectAsActiveMesh = true` (rest-pose bounds are wrong).
- Budget: ~60 fps at spawn and indoors on the dev machine. Check fps and active mesh count before and after; report both if it dropped.

## 6. Verify and report

1. `pnpm format`, then `pnpm check` and `pnpm build`. Fix everything.
2. Browser pass on the target (before/after screenshots), plus a quick look that nothing around it broke. No console errors. Close the tabs you opened.
3. Report briefly: what changed, assets and licenses added, fps, payload size change, screenshot paths, and other parts that could use a pass (untouched). **Don't push**: the user reviews locally and types `/push`.
