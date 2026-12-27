# profile-3d

A 3D portfolio city in the browser: walk around, each house is part of my profile.
Static site (no backend). Plan: [docs/1-plan.md](docs/1-plan.md)

**Edit your profile in [`src/content/profile.ts`](src/content/profile.ts)**: one house per job, plus an
Education & Certificates house. Add `?debug` to the URL for the FPS/state overlay.

Every place has its own link: `#/about`, `#/projects`, `#/education`, and `#/<company-id>` for each job
(e.g. `#/starack`). Opening one drops you there; walking in and out updates the address, and Back works.

```bash
pnpm install
pnpm dev           # http://localhost:28019
pnpm check         # typecheck + lint + format check + import rules
pnpm lint:fix      # ESLint auto-fix
pnpm format        # Prettier: format everything
pnpm build         # static site → dist/
pnpm preview       # serve dist/ locally
```

## Deploy

- **GitHub Pages:** push to `main`. `.github/workflows/deploy.yml` builds and publishes.
  One-time: repo Settings → Pages → Source: "GitHub Actions".
- **S3:** `pnpm build`, then `aws s3 sync dist s3://<bucket> --delete`.

Asset paths are relative (`base: './'`), so the same build works on both.

## Structure

```
src/
  main.ts        registers features
  engine/        no game knowledge: loop, physics, input actions, camera, hit system
  features/<x>/  one folder per feature; exports a Feature with setup(ctx)
  content/       profile data (the only place with portfolio text)
```

## Credits

3D models: [KayKit](https://kaylousberg.com) City Builder Bits, Furniture Bits, Adventurers and Skeletons by Kay Lousberg (CC0), and [Kenney](https://kenney.nl) starter kits (MIT). Details in `public/models/CREDITS.md`.
