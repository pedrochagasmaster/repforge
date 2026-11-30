# Taurifer backlog

The only list of open, deferred and paused work. Order is top to bottom within each section; plans are implementation history and contracts, not another queue.

## Now (before alpha)

- Plan 059: starts once the owner's real-phone testing below is done (owner, 2026-11-15). Validate one release candidate end to end on one commit, including accessibility, privacy, telemetry, offline and update behavior.
- Real-phone pass (owner testing over several days from 2026-11-15): install, install transfer, a full workout with the keyboard and 200% text, a setup link opened into the installed app, Android installed-app launch, program generation and Your profile, plus wheel/sheet/dock behavior; include iOS/VoiceOver and Android/TalkBack on the release candidate.
- Backup cue (Packet E, #811, promoted from Later): a quiet "Save a backup copy" on the finish screen once three saved sessions and seven days have passed since the later of the last backup and the last "Not now"; same file as Settings' export, to the share sheet or a download; no cloud sync. Owner to approve the trigger rule, whether it also appears on Today, and the EN/PT copy.
- Install-transfer latch on a short provider outage (#842): from 15:50 to 16:18 UTC on 2026-11-26 the watcher's provider listing through the Cloudflare API was refused (error class `rejected`, 10 times) or failed (`request-failed`, 2 times). Cloudflare had a major "Dashboard and API service issues" incident then (posted 16:03, fix 16:39, resolved 18:17 UTC; cloudflarestatus.com/incidents/xiqj67vl5pqm). Every failure while the incident was open added a generation (10 to 14), and creates stayed off until the manual acknowledgement on 2026-11-28, about two days. Decide whether a provider-list failure during a published Cloudflare API incident, followed by clean passes, should clear itself after a bounded number of clean passes instead of waiting for an owner. Also confirm the rejections had no other cause: the health evidence keeps only the path and error class. No change to the deletion guarantees without owner approval.
- "Transfer not created" while creates are off on our side: the service answers a closed create with the same `503` as its other failures, so the app says "Check your connection and retry" even when retrying cannot help. Needs a distinguishable closed-create answer in the shared contract and EN/PT copy for it (owner approval).
- Failed install-transfer attempts are not measured: telemetry has only `late_install_transfer` with outcome `success`, so how many people met the 2026-11-26 latch (or any failed create, claim or import) is unknown. Propose a closed failure event (state and a coarse reason, no IDs) for owner approval.

## Waiting on owner

- #315 Portuguese exercise names: the 128 movements Generate uses are published (`test/fixtures/generator-pt-names.json`). Remaining: 56 owner approvals saved on `backup/2026-10-15/pt-name-review-progress` for movements Generate does not use, and the other 1,150 drafted names (Build and Import picks), through the existing review tool.

## After alpha (Next)

- Import Hevy, Strong and generic CSV history with preview, source provenance, movement reconciliation, duplicate/unit/date rules, partial failures and rollback.
- Free one-off sessions: manual, classic, muscle-focus and time/equipment adaptation; pure one-offs never advance or reorder the active program or its progression.
- Validate temporary equipment contexts through one-offs: exact available equipment, compatible substitutions and fewer equipment changes; measure repeated switching before adding persistent gyms.
- Collect alpha data on unsupported import concepts; categorical measurement shipped in #255, and executable grammar expansion waits for evidence of blocked adoption.
- [Plan 085](../plans/085-warmups-partials.md): suggested warm-ups that learn from saved workouts and partial reps after 0 reps left. Preserve working-set slots and full-rep progression. Policy and EN/PT copy approved 2026-11-21; slices #804 (merged), #805 and the Prelude slice in progress.
- Trainer loop (owner, 2026-11-25; replaces the earlier "coach summary share" row): for in-person trainers, a client list on a separate trainer site (`studio.taurifer.com`), program handoff by QR or link with the trainer's name on it, a lifter-initiated "send my training to my trainer", and a program update the lifter accepts without losing history, all over a seven-day encrypted relay. No account or sync. Three trainers approved the [concept mock](design/trainer-loop-mock/README.md) on 2026-11-25. Contract: [ADR 0026](adr/0026-trainer-loop-relay-and-trainer-site.md) (accepted 2026-11-26; open items include legal review, hosting and the relay's production host). Slices: [Plan 086](../plans/086-trainer-loop.md); the relay (#837) and the two document formats (#838) are merged and proven on staging, and the owner's phones read a relay QR code at arm's length on 2026-11-27; slice 0, the app designs and the relay's production host are merged, and production runs at `relay.taurifer.com` with creates off; slice 1b (large-text sheets) and slice 2 (program handoff in the app) are draft PRs awaiting owner review. Absorbs publisher attribution and existing-user setup links below for this scope.
  - Slice 7 field-test kit (scripts, interview, consent draft, device checklist): [`docs/field-tests/trainer-loop-2026-12/`](field-tests/trainer-loop-2026-12/README.md).
- Trainer site editor (2026-11-29, judge, from Plan 086 slice 5): the site edits programs with the review editor (`program-review.js`, Onboarding B's), not the installed editor the approved sheets show, because the installed editor's host glue (row model, canonical intent sync, picker) lives in `app.js`. Extract that glue into a shared module after the onboarding restructuring (#850) lands, then decide whether the site moves to it. The site's exercise picker is a plain searchable list until then.
- Trainer site copy for the owner (2026-11-29, from Plan 086 slice 5): the owner approved the slice 5 gaps on 2026-11-29 (a list saved by a newer site, the plural replace dialog, "on {date}", an invalid backup file). The owner then approved the pages that cannot open a list, the singular and zero forms, and "Copied" after Copy link, all built. Still without words: "Start from one of your programs" for Build a new program (proposals in `studio/HANDOFF-slice5.md`).
- Trainer site storage compaction (2026-11-28, from the #856 review): overlapping training updates are each stored whole, so a session and the program can sit on the trainer's device more than once (about 170 KB or more per extra copy). The review already counts each session once. Storing sessions once per client is a schema change; decide after real update sizes are known.
- Exercise guidance for the 174 movements without an illustration (owner, 2026-11-25): decide between more licensed illustrations, a short text cue, or nothing; beginners and casual users asked for it in the synthetic panel. Builds on the illustration-style item below.

## Bugs after alpha

- Program editor sheet header at 320 wide, 200% text, Portuguese: "Editar treino" is drawn over "Concluir" (found in the trainer-site candidates, #858, `docs/design/trainer-site/sheets/adjust.webp`, bottom row). Fix before the trainer site reuses the editor (Plan 086 slice 5).
- #692: after another tab commits, Review → Confirm → Try again repeats stale errors until reload; with a pending reduce-volume journal and a removed typed set, retry keeps the successor while reload rolls back; reproduce both and reconcile settlement without losing draft bytes, including read-throw/corrupt journals that claim settled then refuse retry.
- Rest clock across tabs (2026-11-29): `docs/contracts/storage-and-state.md` once said tabs share one rest (one bell, an ended rest ends in every tab, a rest id in the record); the app does not (`1c040d2cc` removed it on 2026-11-07). Today, with two tabs of one workout: (1) a rest started in A is not shown in B until B reloads; (2) when both hold the same deadline each rings its own bell; (3) ending it in B leaves A running, and A's next change rewrites the record; (4) ending it in A leaves a hidden B showing it until B reloads. Decide whether to rebuild the sharing (the record would need a rest id and a `storage` listener) or accept per-tab clocks.
- #698: hold a rest-preset save, tap a later preset, then fail the held save; the old write still announces a storage error although the latest preset owns the clock; decide whether that error should be silent.
- #704: reproduce Escape leaving History's delete confirmation open, Library reload adding Back entries with no visible change, text inputs dragging sheets about 8 px, a second finger taking over a held stepper, and an ended rest returning after both remove/write fail and the tab is lost; fix only cases still present.
- #851 review: a trainer's `#r=` link opened while another sheet is open (hash change in the same tab) is dropped with no message, and the fragment with its key stays in the address bar; a reload opens the update. Decide whether the update should wait for the open sheet to close, and remove the fragment either way.
- Discard wins (owner ruling, 2026-11-29; recorded in `docs/contracts/storage-and-state.md`, not yet implemented): a workout discarded in one tab can still be finished from another tab that shows it, because a `clear-draft` whose draft is already absent counts as satisfied; the finish commits and logs the session. It should be refused, log nothing, and tell that tab the workout is gone. A related case: a stale tab's finish of a draft that another tab's unsettled finish already cleared logs the session a second time (draft store model search, deep profile, seed 24, two-tab suite).
- #885: a finish or destructive program change from a stale tab, rejected because an older build wrote flat draft bytes, republishes a draft that was already removed (its tombstone is replaced). The draft store model search holds a failing case for it (`test/generative/regressions/draft-store-known-failures.mjs`).
- #901: a stale tab's finish of a draft that another tab already removed, rejected for any reason (for example one failed storage read), republishes the removed draft over its tombstone. The model search holds a failing case for it (`ci` seed 101).
- A Start refused while another tab finishes a workout (#888) shows the existing recovery card, titled "This workout belongs to an earlier program", which does not describe this case (owner, 2026-11-29: keep it before alpha). Give it its own wording later; the owner approves the EN/PT copy. The refusal carries no draft bytes, so the card falls back to the tab's in-memory recovery record (`workoutDraftRecovery?.raw` in `showDraftInitializationRecovery`, `app.js`) and can offer Copy or Discard for an unrelated older record.
- #886: a draft save behind an unsettled transaction reports `stale` when its queued write landed but the read-back threw; that queued write is later promoted and becomes the draft. The model search holds a failing case for it.
- #887: boot promotes a queued draft write over flat bytes from an older build without keeping those bytes for recovery. The model search holds a failing case for it.
- #889: a rejected finish whose draft removal throws reports `settled` but leaves a `pending-removal` checkpoint, so draft commands answer `checkpoint-conflict` until a reboot. The model search holds a failing case for it.
- #890: a rejected transaction reports `settled` although its compensation write to one replica failed, so localStorage keeps the provisional snapshot until a boot. The model search holds a failing case for it.
- #314: large archived blocks still take about 290 KB; per-set metric definitions were deduplicated, so measure repeated provenance and long set IDs before a reviewed compact-schema migration and size proof.

## Paid tier (gated)

- Advanced first-program generation: specialize supported families around priorities and constraints, explain trade-offs and produce an executable program; requires the shared engine and allocation rules.
- History-aware next program: recommend resume, repair, rebase or switch from complete or partial history; requires lifecycle semantics and real transition data.
- Bounded within-program adaptation: go beyond Free's shipped Plan 082 weekly-review adaptations; ask why, propose one cause-matched versioned change, require approval and evaluate it.
- Program-aware one-off planning: suggest a disrupted session from recent work, time and equipment without changing the program; requires working Free one-offs.
- Multi-gym intelligence: suggest equipment mappings without merging incomparable machine histories; requires proven persistent equipment-context identity.
- Entitlements: record the provider, Pix/card, expiry, restoration, cancellation, refunds, reconciliation and no-clawback behavior in an ADR before funnel work; requires working Pro capabilities.
- Your profile paywall design: the owner's post-alpha choice; everything stays Free in alpha, and payment, lapse or refusal never changes saved evidence or ring fill.
- Paid beta: offer R$24.90/month and R$179.90/year only after all three Pro jobs and the full commerce lifecycle work; distinguish paid, attempted and research access.
- Pro proposition input (owner, 2026-11-25): in the synthetic panel Pro read as vague and unbuilt (137 of 200 "definitely not"); audiences that already own a program saw no value in program generation, and the most willing audience asked for weekly set volume per muscle that adapts to recovery. Hypotheses for the post-alpha Pro decision, not evidence; see [the panel report](evals/synthetic-panel-2026-11-21/report.md).

## After paid-beta economics

- Managed Taurifer AI under ADR 0011: contextual, approved proposals with privacy, provider evaluation, allowances and shutdown controls; no account or LLM dependency in core.
- Cross-program dashboards: add comparisons only when multi-program history and renewal evidence show a useful question.
- Multi-block planning: preserve bounded user-approved changes; requires cross-program evidence and demand.
- Optional sync: core training and record ownership stay independent of the server; requires a demonstrated multi-device or durability problem.
- Native shell: retain the tested web core and add native persistence, billing, lifecycle, notifications and links only when retention, monetization or measured PWA limits justify it. Synthetic panel input (owner, 2026-11-25): nearly every persona read "not in an app store" as a trust and permanence problem; record it as evidence to weigh, not a trigger.
- Creator publishing conveniences, larger pilots and paid acquisition: wait for retention and monetization evidence.

## Later / evidence-only

- Pound display: settle one truthful lb contract for history, targets, increments, `minJump`, parsing and Why; equipment-specific units and a plate calculator wait for observed friction.
- PT default day labels: localize app-authored names or explicitly treat them as user data with PT defaults.
- Swapped-workout headings: keep immutable performed/program titles separate from temporary swap annotations.
- Manual-slot authored load: carry the field through schema, sanitizer, editor, import, setup links and Today/Program/Focus without inventing a load for manual rows.
- Refused setup-link cookie: decide in ADR 0007 whether refusal clears the proposal cookie before changing its behavior.
- Native confirmations: replace remaining destructive/discard `confirm()` calls with the accessible dialog policy while preserving transaction semantics.
- Factory reset: distinguish deleting history, all device data and the installation identifier, with export warnings.
- One-tap +1 rep: test whether faster logging outweighs accidental commits.
- Encrypted export: review passphrase, recovery and failure behavior before implementing client-side encryption.
- More history-import vendors: add only after the Hevy/Strong/CSV foundation sees real switching demand.
- Publisher attribution: version publisher name, handle, description and referral id before creator pilots; provenance never affects recommendations or restyles the app.
- Persistent gym contexts and sibling programs: wait for repeated equipment switching; specify machine identity and comparable history before building.
- Cause-routed interventions beyond weekly review: define evidence, diagnosis, permitted change, cooldown and reassessment only after a new scheduling decision.
- General friction/reason telemetry: closed-enum adoption coverage shipped; broader reason catalogs require a product decision and free text stays outside telemetry.
- Broader program lifecycle: revisit archiving and next-program transitions across authorship only from unmet cases beyond the shipped block lifecycle.
- Existing-user setup links: design non-destructive archive-and-replace before a participant receives a second coach program; retain released payload compatibility.
- Bodyweight and relative-strength trends: add only when enough logged bodyweight answers a real user question; no universal strength score.
- #387 larger-program setup links: use refusal/file-share data to reassess demand; Build/manual programs already have Share as file, so no hosted store is authorized without evidence and a new ADR.
- Managed-import validation: build an independently annotated, consented real-program holdout and measure completion, activation and cost before promoting prompt/configuration changes; keep source text out of telemetry.
- Explain "e1RM" in plain language on Progress without changing the figure or its limits; owner option.
- Larger chart ranges or a global period: reopen only when scoped controls fail real questions.
- Landscape layout and history virtualization: preserve responsive behavior; add dedicated layout or paging only after observed value or measured device limits.
- Web Push and extra reminders: require installed-PWA notification failures that affect retention or safety; backup cues remain separate.
- Executable workout grammar: add supersets, rest, tempo, set kinds, timed/cardio or imported rules only when measured omissions block adoption and the engine can execute them truthfully.
- Contextual guides and further visual changes: require a reproduced accessibility/comprehension problem and current owner-approved design; do not revive old audit batches or change approved modal tips from an old proposal.
- Exercise illustration style, former #296: owner chooses replacement scope, figure, licensed pose sources and thumbnail crop; approve six representative drawings before replacing any of the 96 licensed images.
- Social recruitment, former #282: after alpha opens, decide founder channels and capacity, use real shipped proof in PT-BR posts and recruit one participant at a time; no invented users or claims.

## Engineering

- DraftV2 store model search: generate save, stale-save, removal, fault, quota and reboot commands through production interfaces; turn minimized counterexamples into regressions.
- Durable-state fault hook: inject draft faults through `configureHost`, replacing the undeclared host global and updating the model harness.
- Transfer-client constant drift: verify or add endpoint and size/identifier-limit assertions against the shared contract; the existing parity suite does not prove every duplicated constant.
- Browser-test helpers: share boot, locks, seeding and common assertions without hiding test intent.
- Render/history scans: memoize recommendations per render and picker lookups per log identity, with deterministic row-visit counts and unchanged output.
- Fixed test sleeps: replace waits with observable state, starting with the simulation; preserve every valid assertion.
- Summary-share capture readiness, former #790: `session/summary-share` (phone-390 dark PT) once timed out in `page.waitForFunction` after 20 s during a catalog capture and passed on retry. Keep the full scenario exception so a missed sheet open can be told apart from render or file readiness; no longer timeouts or sleeps.
- Small correctness hardening: reachable dynamic-i18n fallbacks, usual training hour across midnight, and setup URL parsing that fails closed without widening cookie paths.
- Vendored build tooling: refresh the build-time esbuild pin with payload and browser-equivalence evidence; no application dependencies.
- Browser-install caching and split-language catalogs: reopen only from CI cost/time or boot complaints; EN remains the mandatory fallback.
- Generative journeys: expand production-backed onboarding, long histories, skips, overrides, interruptions, transitions and migrations with seeds and minimized failures when scheduled.
- [Plan 087](../plans/087-architecture-entropy-reduction.md), architecture entropy reduction (2026-11-29, [ADR 0027](adr/0027-incremental-architecture-convergence.md) accepted): Track T (T1–T8), Track S (S1–S12), and approved gated packets G1, G2, G5, G7, and G8 are implemented inside the current classic-script architecture. Only the deferred gated packets remain here: G3 (draft mirror Sets to DraftV2 reads, after alpha), G4 (install-transfer markers and freeze, after the `#842` latch decision), and G6 (icon-mask custom properties, folded into the real iOS phone pass). Fixed test sleeps have a shrinking ratchet (T7); conversion stays in the row above. It does not resume the paused migration below.
- Paused architecture migration, former #447/#448/#467: no automatic resume; remeasure current main and get owner scheduling before native ESM, strict JS checking and named commands; preserve durable/offline/transfer protocols, old-worker upgrades and rollback, port retained suites and validate the assembled release before cutover.
- If architecture migration resumes, recheck its unvalidated restored-suite ports, Program Lab native imports, editor/guide catalog states and migration-only answer-rebuild, superseded-motion and import-copy defects; none is a proven main defect.
