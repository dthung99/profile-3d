---
name: optimize-game
description: Find out why the game runs slow somewhere (the town, a world, a room, phones) and make it faster without changing how it looks. Measures in the real browser, compares against the last pushed version fairly, and uses the project's existing speed tools first. Optional target after the command (e.g. "/optimize-game ember crater").
---

## Scope

- Target given (`/optimize-game ember crater`): measure and fix there, then make sure the rest didn't get slower.
- No target: tour every spot (below) and fix the worst first.
- Never trade looks for speed silently. If a fix changes what the player sees (fewer shadows, pop-in), say so in the report.

## 1. Measure in the real browser, not headless

Headless Chromium (swiftshader) runs at about 2 fps and tells you nothing about speed. Use Claude in Chrome on `http://localhost:<port>/?debug` (start `pnpm dev` only if it isn't running already). `window.game` is the GameContext.

The on-screen fps is noisy: the user often has their own game tab open, and the other AI session may be running checks. **Time `scene.render()` itself** and count draws:

```js
const g = window.game,
  s = g.scene,
  e = g.engine,
  w = (ms) => new Promise((r) => setTimeout(r, ms));
const run = async () => {
  let n = 0,
    t = 0;
  const rs = s.render;
  s.render = function (...x) {
    const t0 = performance.now();
    const r = rs.apply(this, x);
    t += performance.now() - t0;
    n++;
    return r;
  };
  await w(2000);
  s.render = rs;
  return (t / n).toFixed(1) + 'ms/' + e._drawCalls.current + 'd';
};
```

Split a frame with scene observables (pairs of before/after): `onBefore/AfterActiveMeshesEvaluationObservable` (choosing what to draw), `onBefore/AfterRenderTargetsRenderObservable` (shadow map), `onBefore/AfterDrawPhaseObservable` (drawing), `onBefore/AfterAnimationsObservable` (skeletons). Game logic: wrap `game.sim.systems[i]` and `game.sim.world.step` (Rapier). In Dec 2026, logic was only ~3 ms; the rest was rendering.

Quick tests:

- `e.setHardwareScalingLevel(3)`: no gain means you're CPU bound (draw calls, mesh count), not GPU bound.
- Shadow map `refreshRate = 0` shows how much the shadow pass costs.

Long evaluations time out after 45 s: split a tour into several calls. Put the player out of harm's way first, or they die and land in god view (all numbers then wrong): `g.sim.hits.get(g.actor.get().id).canBeHit = () => false`.

## 2. Tour (same spots each time, so numbers compare)

Move with `g.bus.emit('player.revive', { x, y, z, yaw: 0 })` (`actor.teleport` doesn't cross into worlds). Fixed camera: `g.camera.camera.alpha = -Math.PI / 2; g.camera.camera.beta = 1.0; g.camera.desiredRadius = 14`.

- Town: plaza (0, -5), north (0, 40), east (30, 10), west (-30, 10)
- Each world's entrance: `g.state.get('worldZones')[i].entry`
- Each world's top: the highest mesh named `flag` in that direction (canyon x > 40, sky x < -40, frost z > 80, ember z < -40)
- A room: `location.hash = '#/education'` (back out: `'#/'`)

## 3. Compare fairly against the last pushed version

The machine load changes from minute to minute, so before/after numbers taken minutes apart lie. Run the old version next to the new one and alternate, in the same tab:

1. `git worktree add <job tmp>/base HEAD`, then `pnpm install --frozen-lockfile --prefer-offline` and `pnpm exec vite --port 28020 --strictPort` there.
2. Copy the save over (another port is another localStorage): on 28019 do `window.name = JSON.stringify(<portfolio-city.* keys>)`, navigate to 28020, write them back, reload.
3. Measure base, then new, then base again. Remove the worktree when done.

## 4. What usually costs, and the fix that exists for it

Most cost comes from how many meshes the engine walks each frame and from draw calls, each counted twice with shadows.

| Symptom                                                             | Where to look                  | Existing tool                                                                                                                             |
| ------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Many static meshes recomputing positions (`!m.isWorldMatrixFrozen`) | scenery, props                 | `Builder.freezeModels`, `freezeTree` (city/kit.ts); props freeze themselves when idle (`Prop.settle`)                                     |
| Many colors = many draws                                            | anything built from boxes      | `paintPlain` + merging: city `mergeStatic` (kit.ts), gear `mergeParts` (engine/Shapes.ts) bake plain colors into vertices, one material   |
| Characters at 6+ draws each                                         | KayKit clones                  | `mergeSkins` in engine/Models.ts (runs for every `clone: true` spawn)                                                                     |
| Far things still switched on                                        | worlds, rooms                  | `Areas` (city/areas.ts): static town by camera far plane; `city.details` (`DETAIL_REACH` 100 m) for loose world parts and house interiors |
| Shadow pass too big                                                 | `NearCasters` (engine/Game.ts) | only casters near the view; small ones (`SMALL_CASTER`) only within `SMALL_SHADOW_REACH`                                                  |
| Dead or idle creatures still drawn                                  | creatures/Creature.ts          | root switches off once shrunk away (`gone()`)                                                                                             |
| Phones                                                              | `ctx.lite`                     | `dropSmallFar`, no real shadows, resolution step-down                                                                                     |

Find the culprit by grouping active meshes by their top node (stop at `area-*` / `detail-*` parents) and counting unique sources × submeshes; instances of one source are a single draw.

## 5. Pitfalls already hit

- **Bounds before the first frame are at the origin.** Call `computeWorldMatrix(true)` before reading bounding boxes at build time (`Areas.add` does).
- **A parent switched off makes `isEnabled()` false.** Code that toggles its own meshes must check `isEnabled(false)` (see the flag toggle in worlds/hazards.ts).
- **Never put a model template into an area**: its instances live elsewhere and would vanish (`sharesMeshes` in city/build.ts).
- **Babylon materials carry built-in plugins.** Don't reject a material just for having plugins.
- **`MergeMeshes` needs the same vertex attributes** on every part (positions, normals, UVs, and colors if any). Wrap it in try/catch and leave the parts separate if it fails.
- **The see-through scenery (engine/Xray.ts) is cheap.** It skips materials named `gear*`, `creature*` and the other entries in its SOLID list, which is why gear uses `gear-plain` and the city `city-plain`.
- **The other AI session edits the same checkout.** Re-read files before editing, and expect the page to reload mid-measure (HMR).

## 6. Verify and report

1. `pnpm format`, `pnpm check`, `pnpm build`.
2. Screenshots: the town, a world, a room. Things look the same, characters animate, see-through still works.
3. Report briefly: before → after (ms per frame and draws, from the fair comparison), what changed, anything that looks different. **Don't push**: the user types `/push`.
