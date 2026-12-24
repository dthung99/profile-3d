# 1. Plan

## Goal

A 3D **portfolio city** in the browser. Visitors walk a character around a small city;
each house is one part of my profile. Frontend only: a static site hosted on
GitHub Pages or S3. No backend, no database, no multiplayer.

## Concept

- **City:** one house per section, generated from a content file:
  - one house per **work experience**
  - one house for **education & certificates** together
  - (more later: projects, skills, contact…)
- **Visiting a house:** walk up to its door (glowing circle) → Enter → fade → you are inside a
  themed room (office / lab / studio per job, library for education). Exhibits inside (desk,
  chalkboard…) open a details panel; posters show highlights; the exit door takes you back out.
- **Camera:** third-person, follows the character.
- **Controls:**

  | Key                 | Action                 |
  | ------------------- | ---------------------- |
  | Arrow keys          | walk                   |
  | Double-tap an arrow | run (while held)       |
  | Space               | jump                   |
  | C                   | attack (3-hit combo)   |
  | Z                   | dash                   |
  | Enter               | open the house's panel |

- **Fun layer:** attacks hit **destructible props** (crates, barrels, signs…) using the
  same hit system. Hit → shake/flash. 0 HP → break + debris that fades out. Kinds:
  - **recoverable:** repairs in place after X seconds.
  - **respawn:** disappears after X seconds, a new one (maybe another variant) spawns
    after Y seconds.
  - **permanent:** stays broken until the page is reloaded.
- **Greybox first:** boxes and capsules until the gameplay feels right, then real models.

## Technology

| Part      | Choice                               | Why                                            |
| --------- | ------------------------------------ | ---------------------------------------------- |
| Language  | TypeScript                           |                                                |
| Rendering | Babylon.js                           | Full 3D engine for the web                     |
| Physics   | Rapier (`@dimforge/rapier3d-compat`) | Character controller, collisions (WASM)        |
| Build     | Vite                                 | Static output in `dist/`                       |
| Hosting   | GitHub Pages or S3 (+ CloudFront)    | Static files only, free or nearly free         |
| Content   | `src/content/profile.ts`             | Edit one file to change the city, no DB needed |
| Tooling   | pnpm, ESLint, Prettier               | `pnpm check` = typecheck + lint + format       |

## Structure

Single app (no monorepo needed without a server). Feature-based inside `src/`:

```
src/
  main.ts          registers features (order: city → props → player)
  engine/          plumbing with no game knowledge: loop, physics, input actions,
                   camera rig, hit system, markers, interactions ("press Enter near X"),
                   modal panel, shadows, debug HUD (?debug in the URL)
  content/         profile.ts: the only file to edit for the portfolio text
  features/
    player/        movement, actions, view, controls
    city/          layout from content, houses, signs, door spots, panels, prop markers
    props/         destructible props (placed at the city's `prop.*` markers)
```

Rules (enforced by dependency-cruiser):

- `engine/` never imports `features/` or `content/`.
- Features don't import each other; they share through the engine (hit system, markers,
  interactions, panel).
- Only `city` reads `content/`. `content/` imports nothing.

## Phases

1. ✅ **Restructure:** remove server/DB/netcode, collapse to one Vite app, deploy script.
2. ✅ **Controls:** new bindings, double-tap run, dash.
3. ✅ **City:** content file → city layout with greybox houses, door triggers, info panels.
4. ✅ **Props:** destructible props with the three kinds
   (crate/barrel = respawn, fence/mailbox/bench = recover, vase = permanent).
5. **Art:** real character model + animations, house models, city dressing.
6. **Ship:** GitHub Pages (or S3) deploy.

## Later

Deliberately delayed. Not forgotten.

- **Mobile:** touch controls (virtual joystick + buttons).
- **More actions:** kick, guard, lock-on, emotes, pick up / throw.
- **Accessories:** items/costumes that change your moveset.
- **Money:** coins dropped by broken props (the only item type).
- **Multiplayer:** visitors see each other (would need a backend again).
