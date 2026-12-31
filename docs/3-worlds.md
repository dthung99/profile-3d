# 3. The four worlds

## Status (built)

All four worlds are in. Terrain is procedural; creatures, boulders, shrines, relics and the canyon arch are designed in Blender:

| World           | Where | Route                                                                                     | Hazards                                                   | Code                                 |
| --------------- | ----- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------ |
| 🪨 Stone Canyon | east  | canyon floor, boulder ramps, spiral of columns to the mesa (~18 m)                        | rolling boulders, crumbling ledge, lift                   | `src/features/city/worlds/canyon.ts` |
| 🌪️ Sky Isles    | west  | bridge climbs to the first isle, 5 plates and hops up to the temple (~40 m)               | gaps, gliding rock, lift, wind gust, springs              | `worlds/sky.ts`                      |
| 💧 Frost Bay    | north | slippery frozen lake, ice floes over a channel, glacier terraces to the ice spire (~18 m) | ice, falling icicles, drifting floes, icy ramp            | `worlds/frost.ts`                    |
| 🔥 Ember Crater | south | stepping stones over lava, a path spiralling up the volcano to the rim (~21 m)            | lava (burns and throws you up), sinking rocks, fire vents | `worlds/ember.ts`                    |

- Shared pieces: `worlds/parts.ts` (columns, slabs, ramps, stairs, rocks, moving and falling platforms), `worlds/hazards.ts` (checkpoint flags, vents, icicles, boulders, wind), `worlds/relics.ts` (shrines), `worlds/index.ts` (sea, bridges, placement).
- Ground types (`sim.grounds`): traction (ice), hurt and bounce (lava, springs), velocity (platforms). Falls (into the sea, off an isle) return you to the last flag.
- Enemies: `src/features/creatures/` (hopper, shooter, charger, flyer, guardian), low-poly instanced, skinned per element, awake only near the player. A guardian has a health bar and opens its world's shrine when beaten.
- Relics: touch the open shrine for 40 coins and a saved "found" flag. The Sky relic gives the Wings (no longer sold).
- Next: relic powers for Earth, Water and Fire; Blender art for landmarks and creatures.

## Idea

Folioville stays the heart. Around it, past a river, lie **four elemental worlds** (Air, Water,
Fire, Earth), one off each edge of town, each reached by **its own bridge**. Clearing a world
earns its **elemental relic**, a new power. All four together unlock a final reward in town.

Pure game: the worlds are not tied to the portfolio. Our own designs and names; classic
four-element inspiration only, nothing taken from an existing show or game.

The town is a long strip (about 190 m along the main street, 120 m wide), not a square: two
short ends (north, south) and two long sides (east, west).

## The worlds (proposal)

| Edge  | Element | World            | Feel                                      | Challenge ideas                                |
| ----- | ------- | ---------------- | ----------------------------------------- | ---------------------------------------------- |
| North | Water   | **Frost Bay**    | frozen sea, ice floes, snowy pines        | slippery ice, floes that drift, icicles fall   |
| South | Fire    | **Ember Crater** | black rock, lava rivers, a small volcano  | jump over fire pits, rocks that sink into lava |
| East  | Earth   | **Stone Canyon** | red cliffs, arches, glowing crystals      | climbs, rolling boulders, crumbling ledges     |
| West  | Air     | **Sky Isles**    | floating islands in the clouds, windmills | wind gusts carry you between islands           |

The Air bridge climbs: a long rope bridge rising into the clouds.

Each world:

- about **2–4 minutes** to clear;
- ends in a **mini-boss or puzzle** at its landmark (ice spire, volcano, crystal arch, sky temple);
- has its own colors and enemies, but the same chunky low-poly look as the town.

## The relics (proposal)

Each gives a power that's fun everywhere, in town too:

| Relic | Power                                                    |
| ----- | -------------------------------------------------------- |
| Air   | **Glide**: hold jump in the air to float down slowly     |
| Water | **Frost step**: water freezes under your feet as you run |
| Fire  | **Flame dash**: the dash leaves fire and hits harder     |
| Earth | **Quake**: a ground pound that breaks big rocks          |

Worlds are free to explore in any order.

**Final reward (built):** the relic tower in the last lot on the right of the street. Each relic lights one of
four sockets above its door; all four open it, and a lift rides up to the roof: the best view in
town, a chest, the "Folioville completed" banner and the 🗼 achievement. No item (wings are strong
enough).

## How you get there

- A river rings the town; a **bridge** on each edge, open from the start.
- Each bridge has an arch in its element's colors, so you can tell where it leads.

## Decisions

1. **Connected (walk-in)**: the worlds sit next to the town, you just walk over the bridge.
   The area system switches far parts off. Each world's models load when you get near its
   bridge. **If that's too heavy (on phones), fall back to separate**: crossing the bridge loads
   the world like entering a house.
2. **Free to explore** from the start: no locked gates.
3. **Pure game**: not tied to the portfolio.
4. Elements, relics, final reward: the proposals above, to confirm.

## Build plan

### Map: islands in a sea

- One big **sea** around everything (a single water plane to the horizon, fog blends it).
- The town becomes an **island**: grass ends a few meters past the hedges in a sandy/rocky shore.
  The hedges get a gap in the middle of each edge.
- **Four bridges** (wooden planks, rails) cross ~14 m of water to four world islands. The Air
  bridge is a rope bridge that climbs into the sky.
- Islands, about 70 × 70 m each, well away from the interiors (x ≥ 300):

  | World        | Where                        |
  | ------------ | ---------------------------- |
  | Stone Canyon | east, x ≈ +90                |
  | Sky Isles    | west, x ≈ −90, up in the air |
  | Frost Bay    | north, past the street end   |
  | Ember Crater | south, behind the plaza      |

### Sky Isles: a climb that tests movement

No ground to walk on: a **vertical jumping course** going up into the clouds.

- Floating **rocks and stone stairs** in a spiral and zig-zags, each jump a little harder: short
  hops, then longer gaps, moving rocks, spring pads, a dash-jump or two.
- Every so often a **big plate** (a wide floating platform) is a rest stop with a checkpoint
  flag, and **enemies on it that stop you jumping on**: flyers that swoop at you mid-jump, a
  shooter that knocks you off, a charger that pushes you to the edge. Beat them (or slip past)
  to keep climbing.
- Wind gusts between plates push you sideways.
- At the top: the sky temple, its guardian, and the Wings.
- A fall drops you to the last plate's flag, never back to the bottom.

### Height (the "depth" the town lacks)

Each world climbs from the shore to a summit **15–25 m up**, in layers you can see from below:

- **Terraces** of chunky 6–9-sided columns (the low-poly hex look), stairs and ramps between them.
- Paths that wind up, with shortcuts for good jumpers (and Wings / spring boots).
- A **landmark** on top, visible from town: ice spire, volcano, crystal arch, sky temple.
- **Checkpoint flags** on the way up: falling (into water or off a ledge) puts you back at the
  last flag, not at the town spawn.

### Danger

| World        | Hazards                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| Frost Bay    | slippery ice (you slide), drifting ice floes to ride, icicles that fall (shadow warns first)            |
| Ember Crater | lava (burns a heart and bounces you up), fire vents that erupt on a beat, rocks that sink when stood on |
| Stone Canyon | rolling boulders down a ramp, ledges that crumble a second after you land                               |
| Sky Isles    | wind gusts that push you, moving platforms and lifts, spring pads, long falls                           |

Water anywhere = back to the last checkpoint, no damage.

### Enemies (new, more varied)

Five behaviors, each reskinned per world:

| Type     | Behavior                                               | Examples                        |
| -------- | ------------------------------------------------------ | ------------------------------- |
| Hopper   | hops at you, hurts on touch                            | lava slime, ice slime           |
| Shooter  | stays put, fires slow dodgeable shots                  | fire spitter, crystal turret    |
| Charger  | winds up, then charges in a straight line              | rock crab, frost boar           |
| Flyer    | hovers, swoops down at you                             | ember bat, wind wisp            |
| Guardian | big and slow; a ground slam sends a ring you jump over | one per world, guards the relic |

Clear the guardian → the relic appears on its shrine.

### Staying smooth on phones

- No skinned characters for the new enemies: simple low-poly shapes, moved by code (bob,
  squash, spin). Each type is drawn as copies of one mesh.
- World scenery merged per color per 64 m area (the area system already built): far worlds
  switch off completely.
- Enemies and moving hazards only run near the camera.
- Few lights, no new shadow casters beyond what's near you.
- Budget: town speed unchanged; inside a world about the same draws as the town. Check on the
  phone with the perf meter after the first world.

### Tools

**Blender does most of the art**, the code does the rules:

- **Blender**: the islands and cliffs, floating rocks and stairs, bridges, landmarks (ice spire,
  volcano, crystal arch, sky temple), the new enemies (in parts the code can move: body, eyes,
  wings), relics, props. Hand-shaped low-poly with flat colors, matching the KayKit town; checked
  with renders before export.
- **Collision from Blender too**: each model carries simple hidden shapes (boxes, cylinders,
  named `col-…`) that the game turns into physics, so what you see is what you stand on.
- **Export**: glTF, compressed like the current models, one file per piece, reused as copies.
- **Code**: placement, hazards, checkpoints, enemy behavior, moving platforms.
- Free CC0 packs where they fit.

### Code changes needed (for review before starting)

- Engine: tag colliders with a ground type (ice, lava, moving) that the player reads; moving
  platforms carry the player.
- Player: checkpoints (falls reset there), lower fall-reset height (water).
- City: island shore, hedge gaps.
- New: worlds (islands, hazards, checkpoints), creatures (the new enemies), relics (Wings from
  Sky Isles; the others save a "found" flag until their powers are built).

## How it gets built

- **Blender (via MCP)** for one-off pieces: bridges, gates, landmarks (ice tower, volcano,
  sky temple, crystal arch), the four relics, terrain (cliffs, islands, lava rock). Exported as
  compressed glTF, same low-poly style as the KayKit town.
- **Existing free packs** (KayKit, Kenney, Poly Haven: CC0 only) recolored or combined in
  Blender to match.
- **AI model generation** only with the user's OK each time (it costs credits), e.g. a boss.
- **Phones first:** low polygon counts, checked with the perf meter as each world is built.

## Order

1. Confirm the proposals above.
2. Build the sea, the town shore and the four bridges.
3. Build **one world fully** as a sample; check looks and phone speed.
4. Build the other three the same way.
5. Items, final reward, polish.

### Relic powers (built)

Each relic is a found-only gear item, equipped on pickup (old saves get it on load):

- **Sky Isles → Wings**: fly and glide.
- **Frost Bay → Frost charm** (`freeze`): every hit you land (fists, weapons, dash, air hits, pets) freezes the enemy in an ice block for 1.5 s; the same enemy can't refreeze for 3 s after. Replaced the Frost staff (owners got their coins and badges back) and the earlier Tide pearl.
- **Ember Crater → Ember sprite** (companion): a flying flame that shoots a fireball at the nearest enemy every 1 s (10 m, 1 damage); hit enemies burn for 2 s (0.5 per second). The AI drone lost its zap and is now the guide only (points to unread rings).
- **Stone Canyon → Stone crown** (head slot; `hearts +1`, `shield`, `steady`): a stone shield blocks a hit and refills 6 s after your last hit; hits that get through take a heart but never push, stun or knock you down.

Blender designs (scenes "Creatures" and "WorldProps") are exported as primitive tables
(`src/features/creatures/shapes.ts`, `src/features/city/worlds/props.ts`; format in
`src/engine/Shapes.ts`) and built and merged at runtime: a few KB, no model downloads.

### Checks (done)

- **Reachability:** a raycast scan of every walkable surface, linked by the real jump (run speed,
  13.5 up, gravity 42, 85% margin), reaches all four summits from town without Wings. The
  canyon's lift is the one moving link; riding it was checked by hand.
- **Phones (lite):** worlds draw 50–70 calls; Ember, next to town, about as many as the town
  itself (~240). Small town props aren't drawn past 90 m on phones.
