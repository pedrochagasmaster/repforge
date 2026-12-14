# Plan 089: Response to the architecture review of 2026-12-08

Status: **proposed, waiting for the owner** (written 2026-12-10 on main at `afe1aa0f5`). Decision: [ADR 0027](../docs/adr/0027-incremental-architecture-convergence.md), unchanged. Predecessors: [Plan 087](./087-architecture-entropy-reduction.md) (complete) and [Plan 088](./088-coordinator-decomposition.md) (paused after X3). Nothing here is scheduled until the owner answers section 7 and the work is entered in [the backlog](../docs/backlog.md).

## 1. What the review asks for, and what this plan does

The review scored the codebase 7.6 overall. Strategy, domain, testing and data scored 8 or more. Two scores are low: modularity (5.8) and long-term maintainability (5.6). Its own summary is "a sophisticated domain engine inside an increasingly difficult-to-maintain frontend monolith", and it recommends keeping the stack and converging in place.

Most of its recommendations already have an owner in Plan 088, which is paused. So this plan does three things:

1. **Resumes Plan 088 as written.** Its packets, rules and order stay in that file. This plan does not copy them.
2. **Adds four tracks for findings Plan 088 does not cover:** test infrastructure, typed contracts, a performance baseline and a storage study.
3. **Moves one piece of Plan 088 earlier:** the read-only half of its workflow-state track, because the review ranks it first and it changes no behaviour.

Out of scope, as in ADR 0027 and the review: a framework, a native rewrite, the module-system migration, and any change to stored data or wire formats.

## 2. Where each finding lands

Numbers are from main at `afe1aa0f5`. The review measured `2904b21d4`; three screens have left `app.js` since.

| Review finding | Its priority | State today | Owner |
| --- | --- | --- | --- |
| Duplicated workout state | P1 | One assignment point for the draft (M0) and the dead `touched` mirror removed (M1). Four mirrors remain: `substituted` with `substitutedRef`, `warmups`, `skipped`, `committed`. | Plan 088 Track M, resume |
| Explicit workflow state machines | P1 | The November audit of 58 workflows shipped two waves (workout save, rest timer, modal lifecycle, share and voice, boot, rest deadline). Durable settlement, entry and import, the editor and transfer were never started. Plan 088 Track F is not started and sits after Track W. | Plan 088 Track F; its read-only half moves earlier as Track F0 below |
| Screen controllers out of `app.js` | P2 | Share, Why this weight and Landing are `create(host)` modules. `app.js` is 27,114 lines (29,367 at the review). Entry, library, editor host, Progress, guides and the workout path remain. | Plan 088 Tracks X and W, resume |
| Machine-checked domain contracts | P2 | Member contract (C2) and four shape contracts (C3) are in the fast lane. A strict `checkJs` ratchet landed after the review (#927) with 12,932 diagnostics baselined, 7,235 of them in `app.js`. Two boundaries have declaration files: durable state (#928) and the program pipeline (#941). No plan owns the rest. | New: Track Y |
| Global mutable state | P2 | 176 column-0 `let` declarations in `app.js`. It falls as screens leave, but nothing reports it per merge and nothing stops a new one. | New: packet C5 |
| CSS by component ownership | P3 | `styles.css` is 10,358 lines with 28 `@ci-domain` regions. | Plan 088 Track K, last, unchanged |
| Test infrastructure debt | P3 | 539 fixed waits in 67 suites; 6 source reads in 5 suites. Both have a shrink-only ratchet and a backlog row, and no plan. | New: Track T |
| Storage simplicity | "investigate" | Two coordinated replicas. Plan 088 excludes a storage redesign. Issue #859 (the pending journal can exceed the localStorage quota) and seven open draft-store issues (#885, #886, #887, #889, #890, #901, #906) sit in this area. | New: Track D, a study only |
| Performance architecture (7.0) | none given | The review states it ran no benchmark. `test/boot-first-paint.mjs` proves the right first surface, not its cost. There is no recorded number for boot on a slow phone. | New: Track P, measurement only |
| Onboarding new engineers (5.5) | none given | The layer map lives in `tools/check-architecture.mjs` (`MODULE_LAYERS`). There is no prose overview: `docs/architecture/` does not exist on main. | New: packet T0 |
| Complete eviction of browser data | noted | `app.js` already requests persistent storage and Settings shows the result. Anything beyond that is sync or backup, which Phase 1 excludes. | No work proposed |

## 3. Resume Plan 088

Section 9 of Plan 088 is the handoff. Its recommended order stands:

1. X4a, free-form import.
2. Triage of the dead reads C3-a to C3-k. Three of them (C3-a, C3-g, C3-i) are owner choices already listed there.
3. X5 to X8, then X4b and X4c.
4. Track M, one mirror per pull request, in the same queue as Track X because both edit `app.js`.
5. Tracks W, F and K, each defined from a fresh coupling report.

The constraint that shapes everything below is in that handoff: **one `app.js` pull request at a time**, about an hour of CI each. The new tracks are built so they do not queue behind it. Tracks T, P, D and F0 touch no shipped file. Track Y touches shipped files and takes turns on the revision line.

## 4. New tracks

Plan 087 section 3 and Plan 088 section 4 apply to every packet: one packet per branch, behaviour-preserving, baseline first, guard with the fix, independent review, no model names. Tiers are Plan 087's (A user data or wire format, B shipped code, C tests, tools and documents).

### Track F0: write down the workflow states (documents and tests, tier C)

Plan 088 Track F changes behaviour and needs the owner per change. Its first step does not: record the states and transitions the code has today. Doing that now means Tracks X and W extract each workflow knowing its states, and the owner sees the gaps early.

| # | Packet | What it delivers |
| --- | --- | --- |
| F0a | Workout session lifecycle (start, edit, finish, settle, recover) and draft recovery | A state and transition table per workflow, checked against the code on main, with every place the code allows a transition the table does not. The earlier audit is an input and must be re-verified: its line references date from November. |
| F0b | Program entry generation, then install transfer | The same. |
| F0c | Transition tests | For each table, one suite that drives the production interface through every listed transition, inside an existing fast-lane owner. It asserts today's behaviour, including the gaps, so a later Track F change must alter a named assertion. |

Each gap becomes one row in Plan 088 section 7 and one question for the owner. No code changes here.

### Track T: test infrastructure (not shipped, tier C, parallel)

| # | Packet | What it does | Proof |
| --- | --- | --- | --- |
| T0 | Architecture overview | One page, `docs/architecture.md`: the five layers, what each root module owns, the `create(host)` pattern, where the gates are, and how to run the three static checks. Module lists are not hand-kept: the page points at `MODULE_LAYERS`, and `check-doc-references` covers its links. | `check-doc-references`, `check-architecture` |
| T1 | Fixed waits, the six largest suites | `motion-integration` (89), `simulation` (83), `rest-timer` (34), `sheet-swipe-dismiss` (30), `focus-mode` (27), `today-day-picker` (23): 286 of 539. Each wait becomes a wait on the condition it stood for (a settled animation, a store write, a rendered row), through one helper in `test/lib/`. One suite per pull request. A wait that hides a real race is a finding, not something to paper over. | The suite green in CI on three consecutive runs; the ratchet count pruned |
| T2 | Fixed waits, the remaining 61 suites | Same method, batched by area. Stop and report if the helper needs a hook the app does not have. | As T1 |
| T3 | Source reads | Replace the 6 reads of application source in 5 suites with an assertion on behaviour or on an exported member. Extend the `app-source-scraping` rule to layer 3 module text, the gap Plan 088 C4 recorded. | Ratchet at 0 |

Targets: fixed waits below 150 after T1 and T2a, 0 as the end state; source reads 0.

### Track Y: typed contracts (shipped, takes turns on the revision line)

The ratchet exists. What is missing is an order and an end state.

| # | Packet | Scope | Tier |
| --- | --- | --- | --- |
| Y1 | Layers 0 and 1 not bundled into the Workers | `progression-engine.js` (198), `progress-model.js` (184), `program-transition.js` (207) and the smaller primitives: a declaration file for each boundary result, diagnostics to 0, baseline pruned. | B |
| Y2 | Layers 0 and 1 bundled into the Workers | `workout-draft.js` (413), `state-schema.js` (225), `program-entry.js` (273), `install-transfer-contract.js`. One batch, one redeploy from the green head (hard rule 18). Output byte-identical, shown on the existing hash fixtures. | A, gated |
| Y3 | Layer 3 modules | `program-editor.js` (832), `motion-layer.js` (398), `history-ui.js` (372), `share-cards.js` (357), `landing-ui.js` (352), `program-review.js` (317). After the module's Track X packet where one is pending. | B |
| Y4 | New modules arrive typed | Rule: a root script added after this plan enters with no baseline entries. Each later Track X and W packet types the host interface it defines. | C |
| C5 | Coordinator state ratchet | `app-coupling.mjs` prints top-level state names and `let` count; the checker fails when `app.js` gains one. The count is reported in each Track X, M and W pull request. | C |

`app.js` itself is not a target: its 7,235 diagnostics fall as code leaves, and typing code that is about to move is wasted work. Types replace the shape contracts of C3 only where they prove the same thing; a contract that checks produced values on fixtures stays.

The lint baselines that arrived with the ratchet (241 empty catches, 189 runtime `typeof` checks, 97 thin wrappers, 60 over-long functions) shrink inside these packets and Tracks X and W. They get no track of their own.

### Track P: performance baseline (not shipped, tier C)

The review gave 7.0 without a measurement. Measure before changing anything.

| # | Packet | What it delivers |
| --- | --- | --- |
| P1 | Boot cost | From a production-equivalent serve, cold and from the service worker, at 4x and 6x CPU slowdown: script parse and compile time per file, time to the first real surface, long tasks during boot, transfer size per asset. A tool under `tools/`, listed as manual, and a short report under `docs/measurement/`. No new pull-request command. |
| P2 | Interaction cost | The same harness on the three hot paths: logging a set in Focus, opening Progress with a long history fixture, opening the exercise picker. Frame times and long tasks. |
| P3 | Decision | With the numbers: either "no work, record the budgets" or a named packet per problem. Candidates only if the numbers support them: deferring scripts a first-time visitor never runs, and splitting the language catalogue (already a backlog row with its own reopen condition). |

One real-phone reading in the Plan 059 pass anchors the emulated numbers.

### Track D: storage study (document only, tier A reviewer)

The review asks whether one authoritative store could give the same guarantees, and says not to change it without characterization. The characterization exists (the draft-store model search, #891). The owner's rule of 2026-11-07 and the ADR 0027 gate stand, so this track produces a document and no code.

| # | Packet | What it delivers |
| --- | --- | --- |
| D1 | Guarantee inventory | Each guarantee the two-replica design gives today, the failure it protects against, and the test or model property that proves it. Built from `docs/durable-state-reconstructed-model.md` and the model search. |
| D2 | Options | Three options measured against that inventory: keep as is; IndexedDB authoritative with localStorage reduced to a small recovery pointer; IndexedDB only. For each: guarantees lost, lines and host callbacks removed, migration and old-worker rollback path, and what happens to #859 and the open draft-store issues. |
| D3 | Recommendation as a proposed ADR | For the owner. If the answer is "keep", the ADR records why and the question closes. |

## 5. Order

Two lines run at once. The revision line carries one pull request at a time; the other line does not ship.

| Stage | Revision line (serial) | Not shipped (parallel) |
| --- | --- | --- |
| 1 | Plan 088: X4a, C3 triage, X5 to X8, X4b, X4c, then Track M. Y1 takes a turn when the line is free. | T0, F0a, P1, D1, C5, T1 |
| 2 | Release candidate and Plan 059, if the owner agrees (section 7, question 1) | F0b, F0c, P2, P3, D2, D3, T2, T3 |
| 3 | Plan 088 Track W, then Y2 (one redeploy), Y3, then Track F changes the owner approved | Y4 rule |
| 4 | Plan 088 Track K | — |

Stage 1 holds about fourteen `app.js` pull requests (X4a to X8, four mirrors, the C3 deletion, Y1). At one CI round each plus review, that is the long pole.

## 6. How we know it worked

Line count stays a reported number, not a gate (ADR 0027). The gates are the baselines, which may only shrink.

| Measure | Today | After stage 1 | End state |
| --- | ---: | ---: | ---: |
| Draft mirror collections in `app.js` | 5 names | 0 | 0, enforced |
| Screens implemented in `app.js` (Plan 088 section 3 candidates) | 6 of 9 | 1 (the workout path) | 0 |
| Column-0 `let` in `app.js` | 176 | reported per merge, may not rise | set after Track W's report |
| Strict type diagnostics outside `app.js` | 5,697 | layers 0 and 1 unbundled at 0 | 0 |
| Fixed waits in tests | 539 | below 260 (T1) | 0 |
| Suites reading application source | 6 reads | 6 | 0 |
| Workflows with a written state table and a transition suite | 0 | 2 | 4 |
| Boot cost on a slow phone | not measured | measured, budget recorded | budget held in the full lane, if P3 says so |

## 7. Decisions for the owner

1. **Does the release candidate wait for all of Plan 088?** The decision of 2026-12-09 says yes; the handoff then asked whether Plan 059 could start after Tracks M and X. Recommendation: cut it after M and X (stage 1). The review rates the architecture 9.0 for alpha validation and puts the risk in later feature growth, and Track M, the one packet set that touches what a lifter does mid-workout, is inside stage 1. The cost is that Track W then moves code that real testers are using.
2. **Approve the four new tracks as scoped?** T, P, D and F0 ship nothing. Y1 and Y3 are shipped and behaviour-preserving. Y2 needs one Workers redeploy.
3. **The three choices already waiting in Plan 088 section 9** (C3-a, C3-g, C3-i: delete the dead path or make the feature show).
4. **Track D's end point.** Confirm it stops at a proposed ADR and that no storage code changes before alpha.
5. **Model tier** for the implementation sessions, as Plan 088's handoff asks before any session starts.

## 8. Risks

- **The revision line is the bottleneck.** Every extra shipped packet delays the release candidate by about a CI round. Track Y is the only new shipped work, and only Y1 is in stage 1; it can move to stage 3 with no other effect.
- **Converting waits can expose real races.** That is the point, but each one found is a product defect to file, and the suite stays on its ratchet until the defect is fixed.
- **A state table can go stale.** F0c exists so that the table is held by a test, not by a document.
- **Typing a Worker-bundled file can change emitted text.** Y2 is one batch with a byte-identity proof and one redeploy for that reason.
- **The study could invite a storage rewrite before alpha.** Question 4 closes that.

## 9. Progress log

| Date | Packet | Pull request | Result |
| --- | --- | --- | --- |
| 2026-12-10 | Plan | this one | Written. Nothing scheduled. |
