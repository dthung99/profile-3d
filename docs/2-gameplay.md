# Gameplay ideas

Ideas to make the portfolio more fun to explore. Discuss first, build later.

Status: 💬 discussing · ✅ agreed · 🔨 building · ✔️ done · ❌ dropped

## Goals

- A visitor should have fun in the first 30 seconds and want to open every house.
- Gameplay leads to content (it never hides it): someone in a hurry can still read everything.
- Light and fast: static hosting, ~60 fps, works on a laptop.

## User's ideas

### U1. God view (second camera mode) ✔️

Two modes: the normal **play view** (walk the character) and a **god view** (fly around freely).

- **Enter:** press K. The character collapses where it stands (a "you died" moment) and stays lying there.
- **In god view:** fly the camera freely, no character.
  - A sidebar on the left lists every house (and room): click one to fly there.
  - Click any ring directly to open its content. HR can read everything without playing.
- **Leave ("descend"):** the character stands back up and you play again.

Notes from discussion:

- Great for HR, recruiters and phones: no keyboard skills needed.
- Needs a visible on-screen button too (e.g. "👁 Quick view"); a hidden K key alone won't be found.
- Wording: avoid "you killed yourself" on a professional site. Prefer a playful but neutral line, e.g. "You fainted… spirit mode" or a ghost theme, with "Wake up" to leave.
- ✅ **First visit:** start in play view. A small closable popup says, as a joke, something like "Press K to become a god 👻". Pressing K shows a game-style "YOU ARE DEAD" screen, then god view. This makes it clear the two modes exist and you can switch.
- ✅ **Descend** at the spot the camera is looking at (doubles as fast travel); the body fades away.
- ✅ **Sidebar** lists houses and rooms (Customization Group, Starack, Projects, Education, Basement); clicking a room flies inside it.

### U2. Equipment ✔️

Items that change what the character can do. Draft from Claude, to discuss:

- **How you get them:** only the **🐛 pet bug** is found, in the basement (the secret cheat). Every other item is **bought** (the fairy-light cape becomes a normal shop item).
  - ✅ **🐛 Pet bug** (companion, basement only, can't be sold): **walk through walls** (no-clip), even into houses without using the door. "It's not a bug, it's a feature."
  - ✅ **Back items:** fairy-light cape = glide (hold Space, fall slowly, no height gain); wings = real flight with a stamina bar that refills on the ground (expensive). Items are never needed to read content: they only add fun.
  - ✅ **Coins** drop when you break objects (crates, barrels…) and when you defeat enemy bots.
  - ✅ Shop: a market stall on the plaza (see U4).
- ✅ **6 slots**, one item each, all worn at once:

| Slot         | Examples                                            | Effect type                                                              |
| ------------ | --------------------------------------------------- | ------------------------------------------------------------------------ |
| 🎩 Head      | Graduation cap, helmet, wizard hat                  | Vision / defense: see secrets, +1 heart                                  |
| 👟 Feet      | Rocket sneakers, speed boots                        | Movement: double jump, faster run                                        |
| 🪽 Back      | Fairy-light cape, wings, jetpack                    | Air: glide, slow fall, hover                                             |
| 🗡️ Hand      | Wrench, sword, hammer, boomerang, wand, frost staff | Attack style: each one has its own shape (cone, circle, thrown, ranged…) |
| 🐾 Companion | AI drone, cat, little robot                         | Follows you: points to unread rings, collects coins, hits bots           |
| 💍 Charm     | Coin magnet, lucky clover, heart amulet             | Passive (no model): pull coins, more coins, health regen                 |

- No off-hand slot (clashes with attack animations, a lot of 3D work for little gain).

### U4. Store & first visit ✔️

- ✅ A **store with a shopkeeper NPC** on the starting plaza, on the right side (opposite the welcome sign, where the crates are now).
- ✅ The character **spawns at the store**. The store area is a **safe zone** (no bots).
- ✅ **First visit flow:** spawn at the store → the "Press K to become a god" joke popup → then the store opens, so visitors learn it exists and can buy something right away.
- ✅ **localStorage remembers** the visitor: intro already seen (no popup next time), coins, items bought, items equipped.
- Notes (Claude):
  - ✅ **Starter coins:** exactly enough for the cheapest item, the **double-jump sneakers**, so everyone gets a new ability right away.
  - ✅ **Open-air market stall** with a counter and awning (visible from the street).
  - ✅ **Reset progress** button in settings.

### U5. HUD buttons ✔️

- ✅ A **settings** button (reset progress, mute, …) and a **bag** button (inventory: equip/unequip what you bought).
- ✅ Layout: top-left shows ❤️ hearts and 🪙 coins; under it a row of round buttons: 🎒 bag (I), 👁 god view (K), ⚙️ settings. The top-right keeps the camera controls. The god-view sidebar slides in on the left.

### U3. NPCs & enemies ✔️

- ✅ **Several NPC types:**

| Type          | Behavior                                                           | Where                   | Reward                       |
| ------------- | ------------------------------------------------------------------ | ----------------------- | ---------------------------- |
| 🧟 Hunter     | Always knows where you are and runs at you                         | Street, few at a time   | Coins                        |
| 😐 Neutral    | Wanders peacefully, fights back only if you hit it                 | Anywhere outside        | Coins                        |
| 🛡️ Guard      | Defends an area: attacks when you enter, walks back when you leave | Around a treasure chest | Lots of coins from the chest |
| 🏃 Coin thief | Runs away from you; catch it for a big coin pile                   | Rare, random            | Big coin pile                |
| 🙂 Townsfolk  | Friendly, never fights, says one line (a hint)                     | Sidewalks, plaza        | Hints, life on the street    |

- ✅ **Spawning by area, not one global cap:** each street block has its own small group (20–30 NPCs across the world). Only NPCs near the player are fully active; far ones pause or despawn and come back. Per-type limits, e.g. 1–2 hunters, 2–3 neutrals per block, 1 guard per chest, 1 rare thief, 2–4 townsfolk. Tune after measuring fps.
- ✅ **Safe zones always win:** the store, the plaza around it and every interior. Enemies turn back at the edge and never follow through doors.
- Look: KayKit **Skeletons** (CC0, same style and rig as the character); a different variant per type (warrior, mage, rogue, minion) so they're easy to tell apart.
- Character health (hearts). Dying ties into U1: "YOU ARE DEAD", then god view, descend to respawn.
- Gentle difficulty: hunters few and slow, attacks with a visible wind-up.
- Decided: always on (no peaceful toggle).

### U6. Coins & skill badges ✔️

Two currencies: 🪙 **coins** and **skill badges** (the floating tech logos in each house).

- ✅ **Earning a badge:** attack a floating logo in a house to destroy it and get that badge. Each logo can be destroyed **once for the whole game** (until "reset progress"). Saved in localStorage.
- ✅ **After it's destroyed,** the logo lies **flat on the floor**, as if painted on the ground (the room still shows the skill).
- ✅ **Badge families** (each badge keeps its own logo, prices count the family):

| Family            | Badges                                                          |
| ----------------- | --------------------------------------------------------------- |
| 🟦 Languages      | Java, Rust, Python, Go, TypeScript, R                           |
| 🟩 Backend & Data | Node.js, NestJS, Spring Boot, Kafka, PostgreSQL, MongoDB, Redis |
| 🟧 Cloud & DevOps | AWS, Docker, GitHub                                             |
| 🟪 Frontend & 3D  | React, Next.js, Babylon.js                                      |
| 🟥 AI & Research  | Claude, ROS, Google Scholar                                     |

- ✅ **Prices** = coins + a mix of badge families.
- ✅ **Selling** an item gives the badges back; the coins are lost. (A destroyed logo stays flat: the badge goes back to your bag, the logo doesn't respawn.)
- ✅ **Item list & prices (first draft, tune after coin drop rates exist):**

| Slot         | Item                            | Effect                                                 | Price           |
| ------------ | ------------------------------- | ------------------------------------------------------ | --------------- |
| 👟 Feet      | Rocket sneakers                 | Double jump                                            | 🪙 30 (starter) |
|              | Speed boots                     | Run 50% faster                                         | 🪙 60 + 🟦      |
|              | Spring boots                    | Super high jump                                        | 🪙 90 + 🟩🟧    |
| 🎩 Head      | Graduation cap                  | Unbroken logos glow through walls                      | 🪙 50 + 🟥      |
|              | Knight helmet                   | +2 hearts                                              | 🪙 70 + 🟩🟩    |
|              | Wizard hat                      | Magic shield blocks 1 hit every 10 s                   | 🪙 110 + 🟪🟦   |
| 🪽 Back      | Fairy-light cape                | Glide                                                  | 🪙 60 + 🟪      |
|              | Jetpack                         | Hover 2 s, then dash in the air                        | 🪙 90 + 🟧🟩    |
|              | Wings                           | Real flight with stamina                               | 🪙 150 + 🟧🟧🟥 |
| 🗡️ Hand      | 🔧 Wrench                       | Single hit in front: breaks crates and logos in 1 hit  | 🪙 40 + 🟦      |
|              | ⚔️ Sword                        | Cone sweep in front: hits everyone ahead at once       | 🪙 80 + 🟦🟩    |
|              | 🔨 Big hammer                   | Circle ground slam: knocks everyone back, screen shake | 🪙 100 + 🟩🟧   |
|              | 🪃 Boomerang                    | Thrown, comes back: hits along the way, grabs coins    | 🪙 90 + 🟪🟦    |
|              | 🪄 Magic wand                   | Ranged magic bolt                                      | 🪙 120 + 🟥🟪   |
|              | ❄️ Frost staff                  | Frost cone: freezes enemies for 3 s                    | 🪙 130 + 🟥🟧   |
|              | 🪝 Grappling hook _(candidate)_ | Pulls you to a spot, or pulls an enemy to you          | 🪙 110 + 🟧🟦   |
|              | 🍃 Leaf blower _(candidate)_    | Steady push: blows enemies and coins around            | 🪙 70 + 🟩🟪    |
| 🐾 Companion | Cat                             | Picks up nearby coins                                  | 🪙 70 + 🟪      |
|              | AI drone                        | Points to unread rings, shoots enemies                 | 🪙 140 + 🟥🟥   |
|              | 🐛 Pet bug                      | Walk through walls                                     | Basement only   |
| 💍 Charm     | Coin magnet                     | Pulls coins in                                         | 🪙 40 + 🟩      |
|              | Lucky clover                    | +50% coins                                             | 🪙 80 + 🟦🟪    |
|              | Heart amulet                    | Slowly regain hearts                                   | 🪙 100 + 🟩🟧   |

- Only 3 🟥 and 3 🟧 badges exist, so nobody can own everything at once: choose, or sell to free badges.

## Starter ideas (Claude)

| #   | Idea                                                                                                                   | What it adds                             | Status          |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | --------------- |
| 1   | **Collectibles:** one hidden item per house (e.g. a golden star); a counter at the top; collect all for a small reward | A reason to visit every room             | 💬              |
| 2   | **Achievements / badges:** "Opened every door", "Found the basement", "Broke 20 crates"                                | Replay value, shows off the secrets      | 💬              |
| 3   | **NPCs:** a few characters on the street who say one line and point to a house                                         | Life on the street, a guided tour        | 💬              |
| 4   | **Day / night:** a toggle or a slow cycle; street lamps and windows light up at night                                  | Atmosphere, a "wow" moment               | 💬              |
| 5   | **Quest / tour mode:** "Start the tour" sends you house to house with arrows                                           | For visitors who want the story in order | 💬              |
| 6   | **Mini-games inside rooms:** e.g. a quick math puzzle in the basement, a sorting game in the lab                       | Ties gameplay to your story              | 💬              |
| 7   | **Vehicles:** hop into a car or bike to drive down the street                                                          | Fun, fast travel                         | 💬              |
| 8   | **Pets / companion:** a small animal that follows you                                                                  | Charm                                    | 💬              |
| 9   | **Guestbook:** leave a message (needs a backend or a third-party service)                                              | Visitor interaction                      | 💬 (not static) |
| 10  | **Sound:** footsteps, door sounds, a soft background track with mute                                                   | Polish                                   | 💬              |

## Decisions

_(agreed items, with notes on how they should work)_

## How to add things (built)

Everything is data. Features talk through `ctx.state` / `ctx.bus`, typed in `src/contracts/game.ts`.

| To add…               | Edit                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| An item               | one entry in `src/features/gear/items.ts` (slot, price, `mods` and/or `swing`); its look in `gear/looks.ts` (optional: falls back to none) |
| A new power (mod)     | a key in `Mods` (`contracts/game.ts`), then read it in `player/PlayerSim.ts` (movement) or `gear/index.ts` (coins, magnet…)                |
| A weapon attack shape | a case in `gear/weapons.ts` `fire()`                                                                                                       |
| An NPC kind           | one entry in `src/features/npcs/defs.ts` (model, brain, hp, speed, coins, cap, hint lines); a new behavior = a brain in `npcs/Npc.ts`      |
| Coins from a prop     | `coins` on its def in `src/features/props/defs.ts`                                                                                         |
| A HUD button / stat   | `ctx.hud.button({ id, icon, key, onClick })` / `ctx.hud.stat(id)` from any feature                                                         |
| A setting             | `ctx.hud.setting({ kind: 'toggle', … })`; persist with `ctx.save`                                                                          |
| A god-view place      | `places` state, set by `features/city`                                                                                                     |

Progress lives in localStorage (`portfolio-city.v1.*`); ⚙️ → "Reset progress" clears it.

## Sound, tutorial, achievements

- **Sound** is all synthesized WebAudio, nothing downloaded. `engine/Sfx.ts` is the mixer: positional `playAt`, reverb per space (open, room, cave), a voice cap and a compressor. `engine/Music.ts` plays generative music (one `Mood` per place, plus a boss mood) and ambience layers. `features/audio` picks them from where you are and plays event sounds. Footsteps change with the surface underfoot (`player/steps.ts`). ⚙️ has Sound and Music toggles.
- **Tutorial:** on the first visit, a skippable card teaches walk, look, run, jump, dash and fight (`features/tutorial`). ⚙️ → "Controls tutorial" plays it again.
- **Achievements:** 17 of them (two secret), on 🏆 / J (`features/achievements`). Add one with an entry in `ACHIEVEMENTS`, counted from a bus event.
