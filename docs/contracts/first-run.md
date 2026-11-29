# First-run no-program state

Owners: `app.js` and `program-entry.js`.

A device that has not been through onboarding holds no program. First-run state is `program: []` with `programMeta.onboarded === false`; there is no bundled starter split, and nothing may mint one behind the lifter's back. The entry hub is the only thing that creates a program, and until it does, Today and the Program tab render their no-program state (`#todayNoProgram` / `#programNoProgram`) and offer setup instead of a session — cancelling out of onboarding is exactly this state, not a fallback program.

Both surfaces gate on `hasProgramContent()` — is there a program at all — which is deliberately blind to `programMeta.onboarded`, because a restored backup or migrated legacy snapshot can carry a real program with the flag unset and must not be hidden behind "No program yet". The Program tab additionally requires the device to be un-onboarded before it shows the invitation, so a lifter who emptied their own program keeps the editor and its Add day. `hasActiveProgram()` stays the separate question of whether the entry hub is replacing something. Browser tests wait on `window.__repforgeBooted` (set at the end of `init()`), never on a day tab, which such a device never grows.
