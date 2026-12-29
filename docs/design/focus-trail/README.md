# Focus trail: a simpler workout screen

**Date:** 2026-12-29\
**Status:** Proposal for owner review, not an approved implementation specification. The app is unchanged.\
**Scope:** The Focus screen: doing a set, resting, effort, correction and warm-ups

The goal is that the lifter always sees one thing to do, and that every function Focus has today stays within reach.

Open [the prototype](prototype.html) from a static server at the repository root. Its copy is Portuguese only and its
workouts are examples. `?inicio=descanso` starts it at a given moment; the comment at the top of the file lists the
other parameters.

## The problem

On the first set of an exercise, the load appears eight times: in the target, in three rows, in three "last time"
lines and in the input field. Effort is also filled in before the set happens, so an untouched value is stored as
`effortSource: "prefilled"` rather than as something the lifter reported.

## The idea

One row of sets, the **trail**, sits under the exercise name. Each set is a cell and stays in place while its content
changes. Everything that would otherwise need its own element happens inside a cell.

![A set, the rest, the answer changing the next set, and the end of the exercise](render/1-session.png)

| Moment | What the trail does | What it replaces |
|---|---|---|
| Doing a set | The current cell is outlined and follows the large numbers | Target, open row and input fields |
| Resting | A bar fills along the foot of the next cell | A separate rest bar |
| Effort asked after the set | The finished cell reads "sobrou ?" until answered | The prefilled effort field |
| The answer changes the plan | The next cell reads "subiu 2,5 kg", and the screen says which plates to load | A repeated "next" line |
| Correcting | Tap a finished cell | A "Corrigir" link |
| Last set done | A + cell adds another set | A "Mais uma série" button |
| Warming up | Warm-ups are the first cells, then leave the row | A separate warm-up state |

![Warm-up, five sets, eight sets, and adjusting a coming set](render/2-sets.png)

With more than three sets, the current cell keeps load and reps, and the others keep reps only. The row never holds
more than five set cells, or four on a 320 px phone: earlier sets fold into "✓ 3 feitas" and later ones into "+2 séries".
Tapping a folded cell, or pulling the trail down, opens the full table with last time and today.

![Distance, dark theme, text at 200% and a 320 px phone](render/3-hard-cases.png)

## Decisions for the owner

The owner has agreed to ask effort during the rest and to keep the sets on screen as a trail. These are still open:

1. **Adjusting a coming set is new.** Focus shows coming sets today but does not let the lifter change them.
2. **Correcting has no written link.** The finished cell is the button. That is quieter, but harder to discover.
3. **The trail replaces the ledger rows.** This changes the earlier decisions to show logged sets in place
   (2026-10-28) and to list the open and all coming sets (2026-11-22).
4. **All new copy** needs approval in Portuguese, and English has not been written.

## What building it would need

- An effort edit after the set is saved, with the next load recalculated during the rest. An unanswered set still needs
  a rule: today's prefilled value is the simplest.
- A place in the workout draft for a coming set's adjusted values, if decision 1 is accepted.
- New reference captures for every workout state in `docs/ui-screens/`.

## What was checked

The prototype was used by touch emulation in Chromium: a whole session, changing the load, answering effort, correcting,
adjusting a coming set and pulling the trail open. Cell text fits in 19 states at 390 px, at 320 px, with effort in
words and with text at 200%. At 200% the middle of the screen scrolls while the main button stays in place. At 320 px,
correcting a set also scrolls.

Not checked: a real phone, a screen reader, a save failure shown over this screen, and English text lengths.
