# Focus: every set is a prediction about you

**Date:** 2026-12-29\
**Status:** Exploration for owner review, not an approved implementation specification. The app is unchanged.\
**Scope:** The Focus screen, from the first set of an exercise to the end of the session

Open [the prototype](prototype.html) from a static server at the repository root. Its copy is Portuguese only and its
workouts and calculations are examples. It loads its pictures from `parts/`.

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

## Draw the load, not the exercise

The library has 1,345 movements and 228 kinds of equipment. During a set, what the lifter needs to
see is the load, and loads are few objects.

![Barbell in the dark theme, weight stack, dumbbells](render/4-objects.png)

| Object | Movements |
| --- | --- |
| Sleeve with plates, on a bar | 231 |
| Sleeve with plates, on a machine | 187 |
| Weight stack with a pin (machines and cables) | 318 |
| Dumbbells | 245 |
| Kettlebell | 59 |
| Loose plate | 13 |
| No load: bodyweight, time or distance | 244 |
| Not covered: bands, vests and rare items | 48 |

These counts come from each movement's equipment and metrics in `assets/exercise-catalog.json`. A movement that allows
several kinds of equipment is counted once, under the first match, so they show the scale and are not final assignments.

**How the parts work.** Each part is a 3D model with real proportions, lit and rendered once in Blender by the same
orthographic camera. That camera has no perspective, so the page can place a plate anywhere along the bar and it lands
where the real one would. Seven plates in two colors make every load. Enamel is worn at the edges, steel is knurled
where hands go, and the pictures are in `parts/`.

- The view is one side of the bar, large, because one side is what the lifter loads.
- Plates that were not on the bar at the start of the exercise are orange.
- A stack shows the pin and the numbers on its plates. Real stacks differ, so the numbers are an example.
- Dumbbells stay on their rack, sized by weight, and the view walks along it.

## The load behaves like a load

![A plate change, frame by frame; numbers are milliseconds](render/5-motion.png)

The page draws the parts on a canvas and moves them with a small simulation instead of animations. The rules:

- **Order is real.** To change an inner plate, the outer ones come off first, over the free end of the sleeve. New
  plates enter only after the old ones have left the screen.
- **Nothing passes through anything.** Each plate is stopped by the one before it. The pin leaves its hole before it
  moves and enters only when it faces the next hole. The extra 2.5 kg weight comes down its rod and lands on the stack.
- **Mass shows.** Heavier plates start and move more slowly. Iron meets iron and stops: no bounce, no overshoot. On
  phones that support it, contact gives a short vibration that grows with the mass.
- **Changing your mind is safe.** A tap in mid-movement turns the parts around from where they are.
- **The object keeps its place** on the screen before the set, while confirming and during rest.
- With reduced motion the load changes at once.

`node source/scene.test.mjs source/scene.js` runs hundreds of random and interrupted changes and checks every frame
for overlap, jumps, parts that appear or vanish in view, and movement after contact.

## A flat body holding the real object

![Four exercises as flat silhouettes holding rendered equipment](render/6-figures.png)

These replace the older generated movement pictures. The body is a flat silhouette, the working muscle is orange, and
the equipment is the same rendered object as on the stage. A small one opens the exercise's figure from the header.

- They are made by code: a posed body, a mask per muscle and the equipment models. No image generator is involved.
- The body starts from the MakeHuman base mesh, which is in the public domain (CC0), from the `anny` Python package.
- The code closes each finger until it touches the bar.
- Four exercises exist. Each new one needs its own pose, and machines need their own model. Muscle areas and technique
  need checking by a professional before use. The plates in a figure are an example, not the lifter's load.

**Before this can ship**

- Model the other bars (trap, safety, Swiss and similar), the remaining dumbbell and kettlebell weights, pound plates,
  bands and vests.
- Decide what a movement with no object shows. Bodyweight, time and distance have no design yet.
- Know the equipment. 189 movements list both pin and plate machines, so the app must use the lifter's choice.
- Show plates only where the bar's weight is known. The app knows the 20 kg barbell today, not other bars.
- Have an experienced lifter check every object against real equipment.

The stage band, the dial and rendered objects go further than today's brand guide, which keeps pages flat and orange
sparse. Adopting them needs the owner's approval and an update to that guide.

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

`source/` holds the models, the figures and the scene. The renders need Blender's Python module, NumPy, Pillow, a bold
IBM Plex Sans file saved as `plex700.ttf` in the working folder, and for the figures the `anny` package's mesh.
