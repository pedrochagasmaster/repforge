# ADR 0029: A push to main does not repeat a tree that already passed

- **Status:** Accepted, 2026-12-27 (owner)
- **Decision owner:** Product owner
- **Amends:** [ADR 0022](0022-fast-pr-full-main-verification.md), decision 2, and
  [ADR 0024](0024-targeted-staged-full-lane.md), decision 3, for pushes to `main`
  only
- **Affects:** `.github/workflows/ci.yml`, `tools/ci-plan.mjs`, [`docs/ci.md`](../ci.md)

## Context

A squash merge of a branch that is up to date with `main` produces a commit with
exactly the pull request's tree. `main` then ran both lanes on it again. In the 30
days to 2026-12-25, 97 of 138 finished pushes to `main` tested a tree that a pull
request run had already passed in full. The browser jobs of those 97 runs used 588 of
the 3,213 runner-hours CI spent.

They found no regression. Fifteen went red: three on new generative cases in `fast`,
four on package or artifact downloads, and nine on browser suites that had passed on
the same tree (one run had two of these causes).

The question to the owner was: "may a push to main skip its browser tests when the
identical code already passed them on the PR?" The recommendation was "yes for pushes
to main, no for the nightly run." The owner answered on 2026-12-27: "yes, follow your
recommendation".

## Decision

1. **A push to `main` skips a lane's browser jobs when exactly the same tree already
   passed that whole lane.** The two lanes are decided separately. Everything else in
   the push still runs: `fast`, `service`, `full-fast` and both gates.
2. **The nightly run never skips.** It always runs both lanes in full and does not
   look for a proof. It repeats an unchanged tree on purpose, to catch a rare flake or
   a change in the runner machines. A manual run is always complete too.
3. **Proof is a finished, green, first-attempt run of this repository** on the same
   tree, at most seven days old. A cancelled run, a re-run, and a run in which a suite
   passed only on its diagnostic replay are not proof. A targeted full lane never
   proves the complete one. A skipped lane records no proof, so every proof is a real
   run.

## Consequences

- `main` still runs a lane in full whenever its tree has no proof: the branch was
  behind, its full lane was targeted, or it merged before its run had finished. The
  saving therefore depends on how pull requests are merged.
- A flaky browser suite is seen less often on `main`. It is still seen on pull
  requests, where it must be fixed anyway, and in the nightly run.
- A push that skipped its browser jobs is a green run, so it closes an open `main-red`
  issue. If the nightly run opened that issue for a cause outside the code, the next
  pull request or nightly run goes red on it again.
- Pull requests restore the Chromium cache that a browser job on `main` saved. After a
  change to `test/package-lock.json` they may have to download it themselves until
  the next nightly run saves a new one.
