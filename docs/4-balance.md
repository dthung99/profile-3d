# 4. Balance: harder fights, world levels, badge economy

Status: **built (first pass), not playtested yet**. Numbers are starting points, tuned after playtesting.

What's in the game now:

- **Town:** Minion (fast and frail), Hunter (throws bones from 6–9 m), Guard (slow tank, lunges). Ranks ★★ / ★★★ after every 5 wins of a kind (saved as `npc.wins`), with a silver or gold ring and a crown at ★★★. The ★★★ specials are built: Minion double hit, Hunter 3-bone fan, Guard ground slam.
- **Flyers:** melee reaches 1.5 m higher, shots tilt toward the enemy you aim at, and flyers hang dazed for 0.6 s after a swoop.
- **World levels:** a world only goes up: taking its relic turns it ★★, beating the ★★ guardian turns it ★★★ for good (no way back, no picker). The arch shows lit stars, braziers at ★★, and a gold crown with purple fire at ★★★; a gold cup appears once ★★★ is beaten. Enemies get a silver or gold ring and grow per kind (table below).
  - New attacks: hopper long leap (★★) and double hop (★★★); shooter burst of 3 (★★) or 4 (★★★); charger turns once mid-charge (★★) and slams at the end (★★★); flyer faster dive (★★) and dropped rocks (★★★); guardian charge (★★), double slam and 2 damage (★★★).
- **Badges:** every ★★ guardian win pays 3 badges and every ★★★ win pays 5 (`WORLD_BADGES`), so ★★★ can be farmed. Each badge's family is random, weighted by how many of that family the shop asks for (`gear/economy.ts`, tested).
- **Hazards:** icicles scale (2 at ★★, 3 at ★★★); boulders roll at you from random sides in the canyon (★★ one, ★★★ two, mixed and bouncing); lava vents get random timing, the path cracks and erupts under you, and lava bombs fly in at ★★★; Sky Isles has random gusts (★★+), turning gusts at ★★★, smaller stones at every level, and crumbling stones at ★★★. Every aimed trap warns first and leaves you alone within 4 m of a flag.

Also built (second pass):

- **Gates:** each world has its own entrance arch designed in Blender (`gates.ts`): sandstone and crystals, marble and gold wings, ice and icicles, basalt and lava.
- **★★★ enemies:** hoppers split into 2 small ones; shooters' shots leave a 3 s fire / ice patch where they were aimed; the guardian calls 2 small hoppers every 12 s and spins (3 m ring) up close. Hoppers and chargers come in groups: each calls one small hopper when it first sees you. The small hoppers come from a pool of 8 per world.
- **Terrain:** a canyon rockfall with ledges at ★★ (the low ledge gone and a second rockfall at ★★★); thin ice on Frost Bay's lake (3 patches at ★★, 7 at ★★★) that drops you back to the flag; floes drift faster at ★★★; a stretch of Ember's path falls away at ★★★ (one stepping rock left); Sky stones that drift from ★★; gusts drain wing stamina at ★★★.
- **Fewer flags at ★★★:** one checkpoint per world is gone at ★★★.
- **Name tags:** a ranked town fighter shows its stars and rank as you come close.
- **After a guardian:** a toast says which level just opened and what its guardian pays (★ gives the relic only).

Goals:

- The town stops being a walk-over, but stays fair for a first-time visitor.
- Every world has 3 levels: level 1 gives the relic, levels 2–3 pay the badges the shop needs.
- Finishing all 12 world levels (with no town badges at all) is enough to buy **everything**.
- No new models, nothing heavy: ranks are rings, size and a crown; hazards wake up only near you.

---

## 1. Town fighters

### Today

| Fighter | hp  | Run | Damage | Wind-up | Cooldown | Reach |
| ------- | --- | --- | ------ | ------- | -------- | ----- |
| Minion  | 5   | 4.6 | 1      | 0.7 s   | 1.2 s    | 1.5 m |
| Hunter  | 8   | 5.2 | 1      | 0.75 s  | 1.4 s    | 1.5 m |
| Guard   | 14  | 5.0 | 1      | 0.8 s   | 1.1 s    | 1.5 m |

They all fight the same way: walk up, slow swing, 1 heart.

### Different styles (rank ★)

| Fighter | Style                                      | hp  | Run | Damage | Wind-up | Cooldown | Reach | New                                              |
| ------- | ------------------------------------------ | --- | --- | ------ | ------- | -------- | ----- | ------------------------------------------------ |
| Minion  | Fast and frail, comes in pairs             | 4   | 5.4 | 1      | 0.5 s   | 1.0 s    | 1.6 m | —                                                |
| Hunter  | Ranged: keeps 6–9 m away and throws a bone | 7   | 5.2 | 1      | 0.6 s   | 1.8 s    | 12 m  | Bone throw (dodgeable, like the canyon shooters) |
| Guard   | Slow tank, heavy hit                       | 18  | 4.2 | 1      | 0.9 s   | 1.3 s    | 2.2 m | Lunge: steps 2 m in as it swings                 |

### Ranks

Each fighter type counts how many you have beaten. After **5 wins** of a type, that type comes back one rank up. The count is saved, and ranks never go down.

| Rank         | Mark                                   | hp   | Speed | Damage | Wind-up | Coins | Extra                                                                              |
| ------------ | -------------------------------------- | ---- | ----- | ------ | ------- | ----- | ---------------------------------------------------------------------------------- |
| ★ Rookie     | —                                      | ×1   | ×1    | 1      | ×1      | ×1    | —                                                                                  |
| ★★ Veteran   | Silver ring under the feet, 10% bigger | ×1.6 | ×1.2  | 1      | ×0.8    | ×1.5  | Reach +0.4 m                                                                       |
| ★★★ Champion | Gold ring, small crown, 20% bigger     | ×2.5 | ×1.4  | 2      | ×0.7    | ×2.5  | One special: Minion double-hit, Hunter 3-bone spread, Guard ground slam (3 m ring) |

- Rings and crowns are shared instanced meshes: one draw call each.
- The NPC's name tag (on hover/aim) shows the stars.

---

## 2. World levels

Levels go up by themselves and never back: taking the relic turns the world ★★, beating the ★★ guardian turns it ★★★. The gate shows the level. Each level has its own checkpoints and its own "finished" flag.

**Finishing a level** means beating its guardian. At levels 2 and 3, the guardian drops the level's badges, and the shrine shows a trophy (a look only) once level 3 is done.

### Enemies per level

|            | Level 1     | Level 2           | Level 3                                 |
| ---------- | ----------- | ----------------- | --------------------------------------- |
| Enemy rank | ★           | ★★ (silver ring)  | ★★★ (gold ring)                         |
| hp / speed | ×1 / ×1     | ×1.6 / ×1.2       | ×2.5 / ×1.4                             |
| Attacks    | Today's one | + a second attack | + a third attack, come in groups of 2–3 |
| Guardian   | Today       | +1 move, ×1.6 hp  | +2 moves, ×2.5 hp, 2 damage per hit     |

Each kind grows in its own way, so ranks keep their character (multipliers vs level 1; the ×1.6 / ×2.5 above is the average):

| Kind             | Today (hp, speed) | Level 2                                     | Level 3                               |
| ---------------- | ----------------- | ------------------------------------------- | ------------------------------------- |
| Hopper (swarm)   | 3, 4              | hp ×1.3, speed ×1.35                        | hp ×1.7, speed ×1.6                   |
| Flyer (pest)     | 3, 3              | hp ×1.3, speed ×1.4                         | hp ×1.7, speed ×1.7                   |
| Shooter (turret) | 4, 0              | hp ×1.6, fires 30% more often, faster shots | hp ×2.5, fires 60% more often         |
| Charger (tank)   | 6, 2              | hp ×2, speed ×1.15, charge ×1.3             | hp ×3.2, speed ×1.3, charge ×1.5      |
| Guardian (boss)  | 30, 2.4           | hp ×1.6, speed ×1.15                        | hp ×2.5, speed ×1.3, 2 damage per hit |

Town fighters follow the same idea: Minions mostly get faster, Guards mostly get tougher, and Hunters fire more often and farther.

The new attacks reuse the existing projectiles, slams and dashes:

| Enemy    | 2nd attack (level 2)         | 3rd attack (level 3)                      |
| -------- | ---------------------------- | ----------------------------------------- |
| Hopper   | Leap at you from 5 m         | Splits into 2 small hoppers on death      |
| Shooter  | 3-shot burst                 | Shot that leaves a short fire / ice patch |
| Charger  | Charge turns once toward you | Ground slam at the end of the charge      |
| Flyer    | Dive bomb                    | Drops a rock from above while circling    |
| Guardian | Ring slam (3 m)              | Summons 2 hoppers, plus a fast spin       |

### Terrain per level

The map stays the same; each level adds things on top.

| World        | Level 2                                                                                            | Level 3                                                     |
| ------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Stone Canyon | Rockfalls block the main canyon path → side ledges. Rolling boulders on 2 slopes.                  | More boulders, some ledges gone, checkpoints further apart. |
| Frost Bay    | Thin ice patches that crack 1 s after you step on them (fall into cold water: back to checkpoint). | More thin ice, sliding floes that drift.                    |
| Ember Crater | Short lava jets on a timer along the path.                                                         | More jets and faster timers, some bridges gone.             |
| Sky Isles    | See below.                                                                                         | See below.                                                  |

### Hazards: unpredictable, not just more

Fixed paths and fixed timers are easy to learn and then trivial. From level 2, every hazard **aims at you or picks a random spot**, always with a short warning so it stays fair.

| Hazard               | Level 1                       | Level 2                                                                                               | Level 3                                                                                                                     |
| -------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| ❄️ Icicles (Frost)   | One every ~2.4 s on your spot | Every ~1.6 s, plus a 2nd one near you                                                                 | Every ~1.1 s, 2–3 in a small spread, shorter shadow                                                                         |
| 🪨 Boulders (Canyon) | Fixed lanes (as today)        | Roll from a random slope edge toward where you stand, 1.5× bigger. A rumble and dust puff 1 s before. | Two at once from different sides, sizes mixed (1×–2×), some bounce once                                                     |
| 🔥 Lava jets (Ember) | Fixed timer                   | Random timing; a jet erupts under you after a glowing crack warns for 0.8 s                           | Jets also follow you: one every ~2 s under your spot, plus lava bombs arcing from the crater (shadow marks where they land) |
| 🌪️ Wind (Sky)        | None                          | Gusts from a random direction every 4–7 s; leaves and swirl lines show the direction 1 s before       | Stronger, longer gusts that change direction mid-jump, and drain wings stamina faster                                       |

Rules that keep it fair:

- **Always a tell:** a shadow, crack, rumble or swirl 0.8–1 s before.
- **Calm at checkpoints:** no hazards within 4 m of a checkpoint flag.

### Sky Isles: the hardest climb

At every level Sky Isles is a real jumping course; the other worlds only have optional jumps.

- **Level 1 (rebuild):** smaller stones and wider gaps that need a full jump. Two slow-moving stones.
- **Level 2:** wind gusts push you sideways in 3 spots (an arrow and swirl shows where). More moving stones.
- **Level 3:** some stones crumble 1 s after you land, and they come back after 4 s. Gaps are near the edge of a double jump.
- With Wings the climb is easier but still not free: stamina is the limit, and gusts drain it faster.

### Performance

- Hazards are in the world's area list, so they only run when you're inside the world, and only the ones within ~40 m tick.
- Boulders, jets and gust swirls are pooled simple shapes, the same as the hit effects.
- Level 3 groups stay within the existing enemy cap per area (phones: fewer, as today).

---

## 3. Badge economy

### What the shop costs (counted from `items.ts`)

| Family    | Badges needed |
| --------- | ------------- |
| Lang      | 12            |
| Backend   | 11            |
| Cloud     | 9             |
| Frontend  | 5             |
| AI        | 3             |
| **Total** | **40**        |

### World rewards (built)

- ★: the relic. ★★: 3 badges per guardian win. ★★★: 5 badges per win, as often as you like.
- Each badge's family is rolled in the shop's ratio (Lang 12 : Backend 11 : Cloud 9 : Frontend 5 : AI 3 today), so over many wins you get what the shop needs. The shop needs 40 badges in all: at least 8 ★★★ wins, and in practice a few more because of the luck of the roll.
- Badges found around town (logos) come **on top**.
- Reward badges are generic family badges, not new logos, so the Badges tab's "found" collection stays as it is.

------------ | ------------- | ------- | ------- | ------ | ------ |
| Stone Canyon | Backend | 5 | 7 | 12 | 11 |
| Sky Isles | Cloud | 4 | 6 | 10 | 9 |
| Frost Bay | Lang | 6 | 7 | 13 | 12 |
| Ember Crater | Frontend + AI | 3 + 2 | 3 + 2 | 6 + 4 | 5 + 3 |
| **All** | | | | **45** | **40** |

- Badges found around town (logos) come **on top**, so you can buy things earlier.
- A small test checks the table: for every family, the world rewards must be at least the shop cost. Change a price without updating the rewards and the test fails.
- Reward badges are generic family badges ("Backend badge"), not new logos, so the Badges tab's "found" logo collection stays as it is.

---

## 4. Build order

1. **Town:** fighter styles plus ranks (rings, crown, saved win counts).
2. **World levels:** levels that go up by themselves, enemy ranks and new attacks, guardian moves.
3. **Badge rewards** plus the economy test.
4. **Terrain:** Sky Isles rebuild first (hardest climb), then the level 2–3 hazards per world.

Each step: `pnpm check`, `pnpm build`, then you playtest before the next step.
