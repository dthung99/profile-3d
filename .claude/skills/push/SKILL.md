---
name: push
description: Check, commit and push the current changes to main (which deploys the site to GitHub Pages).
disable-model-invocation: true
---

Typing `/push` is the user's go-ahead to commit and push to `origin main`. Do it without asking again, unless a step below says to stop.

1. **Look first.** Run `git status --short` and `git diff --stat`. If nothing changed and nothing is ahead of `origin/main`, say so and stop.
2. **Safety.** Stop and tell the user if any of these is staged or untracked-but-not-ignored:
   - anything under `data/` (private CVs)
   - `.env*`, keys or tokens
   - `.claude/settings.local.json`

   Also confirm `git check-ignore data/` still matches.

3. **Checks.** Run `pnpm check` (typecheck, lint, format, architecture rules, tests) and `pnpm build`.
   - If formatting is the only failure, run `pnpm format` and re-run the checks.
   - If anything else fails, stop and show the error. Never push a red build.
4. **Commit.** `git add -A` and write one commit with a short, specific message summarizing what changed (read the diff; no generic "update"). End it with the attribution line from the system reminder, if there is one.
5. **Push.** `git push origin main`, setting upstream if needed. Never force-push. If the push is rejected, run `git pull --rebase origin main`, then re-run step 3 and push again. If the rebase hits conflicts, stop and ask.
6. **Report briefly:**
   - the commit hash and message
   - the workflow run, from `gh run list -L 1`
   - that the site updates at https://dthung99.github.io/profile-3d/ in about a minute

Keep the reply short.
