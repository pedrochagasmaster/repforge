# Profile and Onboarding B Basics

Owners: `program-entry.js` (`normalizeProfile`), `durable-state.js`, and `app.js`.

Onboarding B's Basics (Plan 072: sex, birth date, height, weight, cardio
experience) live in the setup draft while the lifter answers and, at
activation, in the durable state's `profile` record (`normalizeProfile` in
`program-entry.js`). The record is the lifter's own data: it is in a backup
file and in the install transfer, it is listed in Settings with a delete
action, and it never enters the generator request, a setup link, a state
proposal's programming context or telemetry (no event property may name a
Basics answer; `test/telemetry-unit.mjs` enforces it). Only weight is read:
it stands in for bodyweight until a session logs one, and its unit becomes
`settings.unit`.
