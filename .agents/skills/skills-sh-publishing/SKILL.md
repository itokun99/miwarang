---
name: skills-sh-publishing
description: This skill should be used when creating, expanding, validating, or publishing an Agent Skill repository (a repo containing skills/<name>/SKILL.md and meant to be installed with `npx skills add` or published with `gh skill publish` to skills.sh) - including refreshing an existing skill repo's guidance, running the repo's own checker, and deciding whether to commit locally, push, or cut a release.
version: 0.2.1
---

# Publishing an Agent Skill repo (skills.sh)

## Overview

For repos that ship Agent Skills: a `skills/<name>/SKILL.md` with YAML
frontmatter, discovered by `npx skills add <github-url-or-local-path>` and
optionally published with `gh skill publish` to skills.sh. Use this when the
user asks for a new skill repo, wants an existing skill made "more detailed /
more operational", or asks whether a skill change has been pushed or released.

Read the repo's own checker first - it encodes that repo's rules of the road.

## Repo shape

```
README.md                      # install line: npx skills add <owner>/<repo> --skill <name>
LICENSE                        # MIT unless told otherwise
skills.sh.json                 # display metadata: {"groupings":[{"title","description","skills":[...]}]}
scripts/check-skill.mjs        # repo validator (if present - run it, do not reimplement)
skills/<name>/SKILL.md
skills/<name>/references/*.md  # optional, loaded on demand
```

`skills/<name>/` (single-skill layout) is safe for a repo that starts empty;
`skills/<name>/` per skill also works for multi-skill repos. When a repo already
has a layout, extend it - do not restructure.

## Steps

1. **Read before writing.** Read `SKILL.md`, `README.md`, `scripts/check-skill.mjs`,
   `skills.sh.json`, and the current publish state:
   `git -C <repo> status --short`, `git log -1 --oneline`, `git tag --list`,
   `gh release list --repo <owner>/<repo>`.
2. **Plan the expansion as: SKILL.md stays terse, detail moves to `references/`.**
   For a delegation/routing skill the durable payload is: full parameter
   contract, "when to omit" rules for optional params, foreground vs background
   lifecycle, wait/cancel of background IDs, fallback order, error taxonomy
   (quota / rate limit / 429 / catalog mismatch), and a config template. Link
   references from SKILL.md rather than inlining them.
3. **Keep the instructions unambiguous for the reading agent.** State the
   forbidden action in the same sentence as the allowed one ("treat
   `omo.jsonc` as intent-only; always omit `model` and `backend` unless the
   caller explicitly overrides"). Vague guidance is what makes agents guess.
4. **Bump `metadata.version` in the SKILL.md frontmatter and the README title**,
   then run the repo checker and diagnostics:
   `node scripts/check-skill.mjs` (expect `skill check: ok`).
5. **Verify discovery from the local path, not only GitHub:**
   `npx skills add <local-path> --list` must list the skill and print the
   description the installing agent will match on.
6. **Secret scan before any publish:** grep the repo for `apiKey`, `token`,
   `sk-`, `ghp_`; confirm no credentials in README examples.
7. **Dry-run the publish:** `gh skill publish --dry-run` (foreground). Expect
   `Ready to publish!` plus warnings (e.g. "no active tag protection rulesets");
   warnings are not blockers.
8. **Ask before remote writes.** Local commit is a separate, lesser permission
   than push + release. Offer the choice explicitly (commit locally / push /
   push + release). "Commit lokal saja" means: commit, do not push, do not tag,
   and say so plainly in the report.
9. **Report the release delta**: what the remote still serves (previous version
   and commit) vs what is only local, plus the exact commands needed to publish.

## Common pitfalls

- **`gh skill publish` in a background PTY hangs on its interactive prompt**
  ("Add topic agent-skills? [y/N]", "Enable immutable releases?"); typed input
  through `bash_input` is not dispatched reliably. Run it foreground, or use
  `echo y | gh skill publish ...`, or `--no-interactive` when available.
- **`gh` active account may not be the repo owner.** Check `gh api user` against
  `<owner>` and `gh auth switch --user <owner>` before any push or publish;
  otherwise the remote rejects the write.
- **A repo helper/checker defines required tokens** (required `references/`
  files, required version string, lifecycle/fallback keywords, max lines). A
  validation failure is usually a missing token, not a broken script - read the
  checker's assertions before editing prose.
- **Do not let SKILL.md grow unbounded** - many repos enforce a line cap (500 in
  the miwarang-delegation repo). Move detail to `references/`.
- **Committing without pushing is invisible to users:** `npx skills add` and
  skills.sh keep serving the last pushed release. Never report "the skill is
  updated" when only the local commit exists.
