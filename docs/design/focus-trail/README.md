# Focus: every set is a prediction about you

**Date:** 2026-12-29\
**Status:** Exploration for owner review, not an approved implementation specification. The app is unchanged.\
**Scope:** The Focus screen, from the first set of an exercise to the end of the session

Open [the prototype](prototype.html) from a static server at the repository root. Its copy is Portuguese only and its
workouts and calculations are examples.

## The essence

The engine already estimates how strong the lifter is on an exercise, how much they tire from one set to the next and
which load comes next. Today's screen reduces that to "Manter 102,5 kg". Here it is the screen.

Each set is a short loop: **Taurifer predicts, you lift, it learns, the plan moves.** The screen shows one step of the
loop at a time, says one thing and offers one main action.

![Predict, ask, react, and show the plan](render/1-loop.png)

1. **Predict.** "Você deve aguentar 8. Pare na 7." It explains the effort target without a term to learn.
2. **Ask.** After "Feito", the screen shows the reps and asks how many were left.
3. **React.** "3 reps além do previsto. A próxima sobe para 105 kg." The lifter sees that their answer did something.
4. **Show the plan.** The exercise ends with the next session's load, beside the loads that led to it.

One visual rule carries all of it: **filled is what you did, hollow is what Taurifer predicts.** It holds for the reps,
the sets and the sessions. Orange marks the rest running, reps beyond the prediction and the next step.

## Helpful at each moment

![Changing the load, fatigue, a first time, and a first prediction](render/2-helpful.png)

- Change the load and the reps follow: "Com 105 kg, você deve aguentar 7. Pare na 6."
- Later sets account for the lifter's own fatigue: "Aqui você costuma perder 1 rep por série."
- On a new exercise it says that it does not know yet, and what the first set will give it.
- The session ends with what today changed in the next one.

![End of session, dark theme, and a set that went as predicted](render/3-end.png)

## Nothing to learn or remember

- The row of sets only informs. Nothing in it responds to a tap, so the lifter cannot get lost between sets.
- Reps are corrected where they are confirmed, right after the set. If a mistake shows up later, "Corrigir série 1" is
  written on the screen and opens that same step.
- The reps have no buttons before the set, because the lifter only knows them afterwards.

## Limits to keep

- The tone is a quiet training partner. It never calls itself a coach, and it does not celebrate.
- A sentence appears only when the engine has the evidence for it. With little history it says so.
- The effort question never shows the predicted answer, so the prediction cannot steer it.

## Not covered yet

This version leaves out warm-ups, timed and distance work, test sets, many sets and large text. An earlier study,
[details.html](details.html), drew those; they need redrawing in this language. The "···" menu only lists the functions
it would hold. Not checked: a real phone, a screen reader, a save failure and English text.
