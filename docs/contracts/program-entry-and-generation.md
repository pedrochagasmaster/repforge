# Program entry, import, review and generation

Owners: `program-entry.js`, `program-entry-adapter.js`, `program-review.js`, `program-compiler.js`, `generation-candidates.js`, `generation-layout.js`, `program-engine.js`, and `app.js`.

## Program import (file and free-form hand-off)

The import route has two doors. One reads a Taurifer program file; the other
takes a free-form program pasted as text — a coach's message, a note — and
hands it to the lifter's own ChatGPT or Claude for conversion through a link
they tap. This is a hand-off, not an integration: no key, no account, no
request made by the app, and nothing leaves the device until a link is tapped.
The pasted program and the reply are never exported, put in a state proposal,
or logged. They are held for the length of the flow in tab-scoped
`sessionStorage` (`repforge_freeform_session_v1`, carrying source, reply, stage
and last provider), so a phone that evicts the tab during the hand-off does not
lose a coach's message, and they are cleared at all six exits: transition to
review, cancel, start over, switching to the file door, writing the program from
scratch in Build (after a confirmation when text was pasted), and activation. Which
door a staged import came through rides the same tab scope
(`repforge_import_source_v1`) from the review commit to the activation a screen
later, because `importDraft` is already null by then; it holds only
`freeform` or `file`. Which door was last used is remembered across tabs, in the
device-only UI prefs (`repforge_ui_v1`, key `importSourceMode`). The prompt is a reviewed i18n
string (`entry.freeform.prompt`), not assembled in code, and the reply is
validated and reviewed exactly like a file before anything is written. It does
not pull an LLM dependency into Free or core and does not front-run ADR 0011.
See `docs/adr/0014-free-form-program-import-handoff.md`.

The prompt asks for each row's usual English gym name (`englishName`) beside
the name the source wrote. It is a matching hint only: `program-import.js`
ranks the catalog against both names, an exact hit on the English name never
settles a row by itself, a malformed one is dropped, and no program template
carries it. A review row is Likely only when its best reading is close; a weaker
reading is still offered as candidates under No match, outside Use all
suggestions.

## Onboarding review editor

Generate's result screen is onboarding B's review editor (`program-review.js`,
Plan 070, ADR 0020 on PR #350). Each adjustment is one validated edit,
committed to the setup draft as the edited definition; the recommendation it
is compared with is regenerated in memory from the canonical request, generator
version and semantic catalogue identity.
The edit log that lets Undo survive a reload is tab-scoped `sessionStorage`
(`repforge_entry_review_v1`: draft id, the recommendation's fingerprint, the
edits). It is never exported, transferred or logged, is kept after a reload
only when replaying it rebuilds the saved definition, and is cleared on
activation and whenever the setup draft is removed.

## Generation policy

Generation policy is owned by `program-compiler.js`, `generation-candidates.js`
and `generation-layout.js`. When changing generation, split choices, cycle
prescriptions, recipes or rebuild, read `plans/073/implementation-status.md` and
`docs/generator-rule-parity-spec.md`. `generation-layout.js` owns the 13 split
identities and 17 frequency variants; do not add a parallel compatibility list
or restore the retired jobs/time-cut generator. Stored definitions are read by
their authored structure, separately from current generation eligibility.

## Off-main-thread generation worker

Generation runs off the main thread whenever a worker can (#353).
`program-engine.js` is both the page client and its dedicated worker. The worker
imports the exact compiler, transition and catalog script URLs the page loaded
and reads the catalog itself through the integrity-pinned loader, so no catalog
crosses threads. When Workers are unavailable, or the script or catalog fails to
load, the same code runs on the main thread. Generate, the review's
recommendation, the answer chips and Review's block regenerations are therefore
asynchronous. Continue and Update program commit the answers together with their
program, and anything that moves the flow on supersedes a pending generation.
Setup-link decoding still regenerates synchronously.
