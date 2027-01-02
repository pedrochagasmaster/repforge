# Focus: every set is a prediction about you

**Date:** 2027-01-02\
**Status:** Exploration for owner review, not an approved implementation specification. The app's screens are unchanged.\
**Scope:** Every screen of the app: the workout (Today, Focus, the summary, sharing), Progress, History, Program and its
editor, creating a program, the first opening, and Settings

Open [the prototype](prototype.html) from a static server at the repository root. Add `?inicio=hoje` to start on Today, go
through a whole workout and use the four tabs. Its workouts and calculations are examples.

| In the address | What it opens |
| --- | --- |
| `?inicio=s-progresso`, `s-historico`, `s-treino`, `s-ajustes`, `s-criar`, `s-entrada` | One of the other sections |
| `?treino=corpo`, `longo`, `metas` | Movements with no load; a warm-up, eight sets and a test set; the two other progressions |
| `?treino=pior`, `um` | The worst data a person could have; one session and one of everything |
| `?exercicio=Goblet squat` | The workout on that exercise, by its English name in the catalog |
| `?idioma=en`, `?unidade=lb`, `?escuro=1` | English, pounds, the dark theme |

[The exercises page](exercises.html) shows all 1,345 exercises, with search and movement. Both load their pictures from
`parts/`.

## The essence

The engine already estimates how strong the lifter is on an exercise, how much they tire from one set to the next and
which load comes next. Today's screen reduces that to "Manter 102,5 kg". Here it is the screen.

Each set is a short loop: **Taurifer predicts, you lift, it learns, the plan moves.** The screen shows one step of the
loop at a time, says one thing and offers one main action.

![Predict, ask, react, and show the plan](render/1-loop.webp)

1. **Predict.** "Você deve aguentar 8. Pare na 7." It explains the effort target without a term to learn.
2. **Ask.** After "Feito", the screen shows the reps and asks how many were left.
3. **React.** "3 reps além do previsto.", over the next load and the plates to put on. The lifter sees that their answer did
   something.
4. **Show the plan.** The exercise ends with the next session's load, beside the loads that led to it.

One visual rule carries all of it: **filled is what you did, hollow is what Taurifer predicts.** It holds for the reps,
the sets and the sessions. Orange is heat: reps beyond the prediction, the plate that is new, the muscle at work and the next
step.

## Two planes

The screen has a cream ground, where the load lives, and one white sheet floating over it, where Taurifer speaks and the
lifter answers. An earlier version gave every surface thickness, grooves and shine. It looked dated and competed with the
plates, so the surfaces are flat again and only the load looks real.

- **No borders, bevels, gradients or painted materials.** The sheet has one faint ambient shadow. Depth comes from what
  passes behind what.
- **One sheet, always in the same place.** The sentence and the main action are together, and the main button never moves. The
  reason behind the sentence opens with "?".
- **One number, always in the same place.** Load, reps, time and next load take turns in one position at one size.
- **The load is large and always whole.** It stands between the number and the sheet, and keeps its place while the sheet
  changes height. Only the shaft runs off the left edge, as a bar does when you stand beside it.
- **The row of sets needs no box.** Done has a check, current is a white capsule, and the ones to come are plain text. After a
  set, a small pencil on it corrects it.

This is the result of eight scored rounds. [The screen before them](render/28-focus-baseline.webp) and
[after them](render/29-focus-after-the-climb.webp).

## The weight is in the movement

![Tapping Feito and then 4, frame by frame; numbers are milliseconds](render/7-steps.webp)

From one step to the next, things become other things instead of being replaced:

- "Feito" splits into the six answers. The answer that is tapped opens into the next button.
- The rep dots are the same dots throughout. They leave the sheet to be confirmed and return to it with the result, and
  the reps still left come out of the answer.
- The white marker slides from the set that is done to the next one, and the sheet changes height with a spring.
- When an exercise ends, its load leaves to one side and the next one comes in from the other.
- With reduced motion the steps only fade.

## Rest is a ruler of time and the next load

![The rest on a plain set, with a heavier next set, stopped, and in dark](render/37-rest-ruler.webp)

Rest looks like the moment before a set, with the time in place of the load and a ruler of time over it. For a while the ground
filled with orange and its level went down with the clock. Reviewers asked what the level was, and it competed with the load. The
owner asked for the ruler back.

- **One mark is 5 seconds.** Orange marks are the rest still to go, and the black one in the middle is now. A mark grows as it
  comes to the middle and shrinks as it leaves, so the time is seen passing.
- **The time is the one large number,** in the place the load had. The sheet already shows the next load and reps, over the
  plates to put on.
- **The plate that is new starts at the end of the sleeve** and is home when the time is up.
- **Drag the ruler to change the rest.** It follows the finger, keeps its speed when released, and stops on the nearest 5
  seconds. While it is held, the time waits. The −30 and +30 buttons move the same ruler, and so do the arrow keys when it has
  focus. A tap on it changes nothing.
- Tapping the number pauses the rest: the ruler settles and its color fades. When the rest is over, it closes.
- The strip on the other tabs and Today have the same marks.

## Draw the load, not the exercise

The library has 1,345 movements and 228 kinds of equipment. During a set, what the lifter needs to
see is the load, and loads are few objects.

![Barbell in the dark theme, weight stack, dumbbells](render/4-objects.webp)

| Load | Movements | On the stage |
| --- | --- | --- |
| Plates on a bar | 251 | One sleeve, with its plates |
| Plates on a machine | 164 | The machine's arm, with its plates |
| Plates on one end (T-bar, landmine) | 27 | The same sleeve |
| Weight stack, machines and cables | 277 | The stack and its pin |
| Dumbbells | 200 | The rack |
| Kettlebell | 57 | The figure holding it |
| Belt, or help from a band or a partner | 30 | The figure |
| Bands, sleds, vests, loose plates and rare items | 98 | The figure holding it |
| No load: bodyweight, time or distance | 241 | The figure |

The counts come from each movement's equipment and metrics in `assets/exercise-catalog.json`. A movement that allows several
kinds of equipment is counted once, under the first. In six timed holds with a bar or dumbbells the figure is on the stage.

**How the parts work.** Each part is a 3D model with real proportions, lit and rendered once in Blender by the same
orthographic camera. That camera has no perspective, so the page can place a plate anywhere along the bar and it lands
where the real one would. Seven plates in two colors make every load. Enamel is worn at the edges, steel is knurled
where hands go, and the pictures are in `parts/`.

- The view is one side of the bar, large, because one side is what the lifter loads.
- Plates that were not on the bar at the start of the exercise are orange. The sheet shows every plate as a disc, with the new
  one in that color.
- A stack stands in its tower: two uprights, a beam, the guide rods and the cable. It was rendered facing the seven ways the
  machines need. Real stacks differ, so the numbers on the plates are an example.
- Dumbbells stay on their rack, sized by weight, and the view walks along it.

## One scene, two distances

![The squat far, closer and close, and dumbbells in the hands; a machine and the way to its stack; a leg press far and close](render/22-figure-camera.webp)

The figure used to sit in a circle beside the name. It was small, cut the bar and looked like a profile photo. The circle is
gone, and the header keeps only the name.

- **An exercise opens on the person doing one rep.** While the weight goes up, the camera comes in and stops on the load.
- **There is one load, painted once.** The same function draws the plates or the tower at every distance, and the person and
  the machine fade around it. When the camera arrives, the last frame of the trip and the first of the close view are the same
  picture, so nothing blinks.
- **The load stands where it does in a gym.** The tower is beside or behind the seat, square to it and clear of the person's
  path. A cable station has one at each end. The plates of a leg press or a hack squat ride on the sled, and those of a lever
  machine hang on its arm. Today, the exercise sheet and Progress show the same machine.
- **Dumbbells dissolve** from the hands to the rack, because the rack is another place.
- **Nobody waits for it.** Changing the load or pressing a button brings the camera in at once. A tap on the load steps back and
  shows two reps, and another tap returns. A tap on the name opens the large figure and the history.
- **With no load the figure is the load,** so it stays and the camera does not move.
- With reduced motion the screen opens on the load, and a tap switches the two pictures without movement.
- On a shorter phone the load is smaller, and still whole.

`camera=0` to `camera=1` with `parado=1` holds the camera at one distance. The 365 kinds of
load behind all the exercises with both pictures were checked at 320×568, 375×667, 390×844 and 430×932: the near picture
lands on the load and nothing is cut.

## The load behaves like a load

![A plate change, frame by frame; numbers are milliseconds](render/5-motion.webp)

The page draws the parts on a canvas and moves them with a small simulation instead of animations. The rules:

- **Order is real.** To change an inner plate, the outer ones come off first, over the free end of the sleeve. New
  plates enter only after the old ones have left the screen.
- **Nothing passes through anything.** Each plate is stopped by the one before it. The pin leaves its hole before it
  moves and enters only when it faces the next hole. The extra 2.5 kg weight comes down its rod and lands on the stack.
- **Mass shows.** Heavier plates start and move more slowly. Iron meets iron and stops: no bounce, no overshoot. On
  phones that support it, contact gives a short vibration that grows with the mass.
- **Changing your mind is safe.** A tap in mid-movement turns the parts around from where they are.
- **The object keeps its place** on the screen before the set, while confirming and during rest. A plate that the next set
  needs comes down the sleeve as the rest runs out.
- With reduced motion the load changes at once.

`node source/scene.test.mjs source/scene.js` runs hundreds of random and interrupted changes and checks every frame
for overlap, jumps, parts that appear or vanish in view, and movement after contact.

## Any of the 1,345 exercises

![The catalog inside the workout; a held weight, a leg press, light dumbbells; kettlebells, a band that helps, a T-bar, a rower](render/6-any-exercise.webp)

The screen no longer has exercises of its own. Every name, figure and way of loading comes from the catalog, so any exercise
can be the current one.

- **"Ver todos" opens the catalog over the workout,** on "Parecidos": the same main muscle, closest gesture first. Search
  always looks at everything. One tap swaps, and "Voltar para Agachamento" undoes it.
- **The catalog says what to put on the stage.** 435 exercises show a sleeve or an arm with plates, 277 a weight stack and 199 the
  dumbbell rack. In the other 434 the figure takes the stage: 241 have no load, and the rest use a load that only makes
  sense in the hands or on the body, such as a kettlebell, a band, a belt or a weighted hold.
- **A first time never looks empty.** The load starts from the app's own beginner estimate, or from a light default where
  the app has none. The first set says "Faça 10 e sinta quantas sobram.", and the first answer already becomes a prediction.
- Plates on one end, as in a T-bar, are written "na ponta". Dumbbells go from 1 to 10 kg one by one, then by twos.

The mapping is computed by `source/exercises/build.mjs` from each movement's equipment and metrics. The step of a kettlebell,
a band or a sled is an example.

**Before this can ship**

- Model the other bars (trap, safety, Swiss and similar), dumbbells above 32 kg, half kilos and pound plates.
- Three movements in the catalog have no metric at all and would be treated as reps.
- Decide on three new behaviors. The app has no timer for a set today, and the seconds are typed. It asks for reps in
  reserve after timed sets too, and here it would ask for seconds or meters. The next step for time and distance (5
  seconds, 5 meters) is only an example.
- Check the warm-up steps against the plates. Some steps swap a plate that a slightly different weight would keep.
- Know the equipment. 189 movements list both pin and plate machines, so the app must use the lifter's choice.
- Show plates only where the bar's weight is known. The app knows the 20 kg barbell today, not other bars.
- Have an experienced lifter check every object against real equipment.

The surfaces are flat, as today's brand guide asks. The rendered objects, the floating sheet and this use of orange still go
further than the guide. Adopting them needs the owner's approval and an update to it.

## All 1,345 exercises

![The same six exercises: the flat silhouette of the previous version above, the mannequin of this one below](render/18-before-after.webp)

The owner rated the first figures 6 out of 10, a good sketch. This version replaces the flat silhouette with a mannequin that
has volume, anatomy and real depth. It is still drawn by code, in the browser, with no 3D library and no picture of a person.
A later review rated it 8.5 and showed jagged edges, parts that ended in the air and a machine that did not look like one. Each
figure was then looked at large and in motion, and each fault was corrected in every figure that had it.

![The 1,060 distinct figures of the catalog, ordered by muscle](render/16-all-exercises.webp)

**The body**

- **One neutral mannequin,** with no face and no clothes. The shape starts from the MakeHuman base mesh, which its authors
  released under CC0, with face and small detail smoothed away.
- **The joints bend like joints.** The skin follows the bones and is then relaxed, so a deep squat or an arm overhead folds
  without pinching.
- **Hands and feet touch what they should.** Hands close around bars and lie flat on the floor. Toes bend when the heel
  rises, and a kneeling foot rests on its instep. Someone lying down comes down until the skin meets the floor.

**The muscle**

- **20 muscles drawn as in an anatomy plate,** each with its heads, from where it is born to where it attaches. The chest
  shows its two parts, the thigh its separate heads, the abdomen its segments.
- **The working one is orange and swells as it shortens.** The rest of the body stays in one color.
- **A hidden muscle glows through.** In an overhead press the arm covers the shoulder, so the muscle behind it shows softly.
- **The small picture shows the moment that explains it best.** For 11 kinds of movement that is halfway, not at either end.

**The scene**

- **Everything has depth.** Body, bar, bench and machine are painted into one depth buffer, so a hand goes around the bar and a
  plate hangs behind the post without anyone deciding an order. A clean gap separates what passes in front of what.
- **The phone's graphics chip draws it,** through WebGL2, at the full sharpness of the screen, so edges stay smooth. Where that is
  missing, `painter.js` draws the same picture without it.
- **A soft shadow marks the contact with the floor.** There is no other shadow, so the figure still sits well on a flat screen.
- **Free weights travel as they do in the gym,** out and then in, with the forearm upright under the dumbbell. No joint jumps.
- **What the hands hold stays out of the body.** A bar rests on the skin instead of sinking into it, a dumbbell passes beside
  the thigh, and a cable goes around the leg. In 229 figures the hands move a few centimeters for that.
- **Machines are built like machines.** A pad sits on a lever, the lever turns on an axis, and the axis stands on a post. The
  pad follows the arc that this gives, and the platform of a leg press slides on its rails. The bar of a Smith machine only goes
  up and down, and the body adapts to it.
- **Straps and bands rest on the skin.** They go around the limb, follow the head when it turns, and get narrower as they stretch.
  The hands on a machine close around its handles.
- **Everything is held by something.** Each cable has two ends, each piece reaches the floor or the body, and each closed hand
  has something in it. A free hand is open.

**A figure is a combination:** a gesture, then choices such as the load, the angle of the bench, the grip and the side.
"Supino inclinado com halteres" is the gesture `supino` with dumbbells and an inclined bench. One figure takes about 70
characters.

- **124 gestures draw the catalog.** They give 1,060 distinct figures. 491 exercises share theirs with another, usually
  because they differ in the pause, the tempo, the grip or the brand of machine, which a figure does not show.
- **Furniture is drawn by code and fits the body.** Benches, racks, pulleys and machines are placed from where the hips,
  hands and feet are. A new kind of machine is a short function, not a 3D model.
- **The muscle comes from the catalog.** One-sided exercises light only the side that works.
- `source/exercises/resolve.js` reads the exercise's name and chooses the combination. It runs once, when the table is
  built, and the app would receive only the table.
- `source/exercises/clear.mjs` measures how far a weight goes into the skin during the rep and writes into the table how much
  the hands must move away. It also runs only when the table is built, which takes about one minute.

**On a slow phone** the moving figure uses fewer points, and the still one is always complete. In a browser slowed down four
times, on a computer with no graphics chip, the first screen of the library takes about 2.7 seconds, and a moving figure takes
about 40 milliseconds per frame without WebGL. No real phone has been measured, so the speed on a real graphics chip is not
known. The mannequin, the muscles and the two painters are 203 KB of source, about 93 KB compressed.

![The library: everything, a search, an open exercise, and the dark theme](render/17-exercise-browser.webp)

The page is also a proposal for the exercise library: search in either language, with or without accents, eight groups,
and a grid that draws only what is on the screen. Tapping an exercise opens its figure in motion. Tapping the figure
pauses it.

**"Parecidos" lists exercises that could replace this one.** It compares the kind of movement first, such as knee extension or
horizontal press, then whether it works one joint or several, the muscles and the load. The best-known exercises come first, and
near copies of the same exercise do not fill the list.

`node source/exercises/check.mjs` draws every figure at several moments of the rep. All of them pass. Run it in
four parts side by side, `check.mjs 0/4` to `3/4`, and it takes three to four minutes. It fails when:

- a hand or a foot misses its contact, or a joint jumps;
- the skin goes more than 20 mm through the floor, more than 45 mm into a cushion, which would give that much, or more than
  16 mm into anything hard;
- a weight goes more than 20 mm into the body, or the middle of a cable, a band or a bar runs more than 30 mm inside it;
- a weight goes through the furniture (`source/exercises/pass.mjs`), or a hand through what it holds;
- a joint, a hand, a patch of skin or a piece of equipment leaps from one place to another during the rep
  (`source/exercises/leap.mjs`);
- a lever or a bar grows or shrinks during the rep (`source/exercises/stiff.mjs`);
- a cable ends in the air, a piece floats, a machine would fall without the person, or a closed hand holds nothing
  (`source/exercises/hold.mjs`);
- furniture or a fixed part moves by itself, the working muscle never shows, or a picture is missing;
- the body is not in the posture that the name says.

Ten figures still go 16 to 18 mm into the floor, inside that tolerance.

**What is only approximate**

- Axle, safety, cambered, Buffalo, Marrs and Swiss bars are drawn as a straight bar.
- Pin and plate versions of a machine have the same drawing, and machines are generic, not a brand's.
- Muscles are placed by hand from anatomy references. Nobody with training in anatomy has checked them yet.
- In deep crunches and planks the abdomen faces away from the camera, so little of it shows.
- The kneeling machine rotation is drawn seated.
- Rings and suspension straps hang from above the picture, so what holds them does not show.
- 14 exercises have no muscle lit, 13 of them cardio, because the catalog gives none.

## With no load, the body is the load

![Push-up, rest, plank and its question; assisted pull-up, belt, split-squat hold and run](render/8-no-load.webp)

241 movements use no load. The screen keeps its shape, and two rules replace the plates:

- **The body is the load.** With nothing to lift but yourself, the figure takes the stage alone, in clay, with the working
  muscle in orange. Hang a plate from a belt and the plate is there too.
- **A dot is the unit of effort.** It is worth 1 rep, 5 seconds, 5 meters or 1 minute, everywhere on the screen. The
  question follows it: "Quantos segundos sobraram?" offers 0, 5, 10, 15, 20 and 25+.

What each kind of movement does:

- **Reps.** The number is the reps, and there are no − and + buttons because there is nothing to adjust. The body shows
  one rep when the exercise begins, sits down when the set ends and gets back into position for the next one.
- **Time.** "Começar" gives 5 seconds to get into position. Then the screen counts, the dots fill by themselves and the muscle
  heats up. The whole screen is the stop button, because the lifter is on the floor. Dots past
  the prediction are orange. For one side at a time, the dots come in two groups.
- **Distance.** The load is adjusted as usual, and the dots are meters.
- **A machine that helps.** The stack shows the help. Less help is progress, so the line of sessions still goes up.
- **A run.** The figure runs while the time runs and each dot is a minute. At the end the lifter confirms the
  distance, which the app cannot know.

The two resting poses are recipes like the others. A change of pose is a short cut between two
pictures, never a body sliding through the floor.

## Warm-ups, test sets and many sets

![Three moments of a warm-up and eight sets; a test set from invitation to result, and the list of sets](render/9-warmup-test-many.webp)

- **A warm-up is the bar growing.** It uses the app's current steps, for example 20 × 8, 57,5 × 5 and 82,5 × 2. The dots
  are pale because these reps do not count, and "Feito" asks nothing. The rest runs above the next load, since changing
  plates is what the lifter does in that minute. "Pular aquecimento" is always there.
- **A test set is accepted by guessing.** During the rest before the last set, the screen asks "Quantas você faz indo até
  o limite?". Tapping a number is both the guess and the yes, and "Fazer série normal" declines. The guess stays as
  hollow dots, so the result is compared with it at a glance. The app's current limits still decide when to offer one.
- **Many sets stay on one row.** The current set and its neighbors are written out and the others become dots. With more
  than four sets, the header adds "série 5 de 8", and tapping the row opens the full list, where a finished set can be
  corrected.

## Today

![Today, the first workout, a workout in progress, done; an exercise, little time, the week, another day](render/23-today.webp)

Today is the page of the day, as in the app: where the block is, the workout with its loads, and one button. An earlier
version opened on one exercise, with the figure and the load on a stage. The owner found it a copy of Focus, so Today went back
to the list. That list was then redrawn in eight rounds, each one scored by a reviewer who had not seen the others.
[The page before those rounds](render/26-today-baseline.webp) and [after them](render/27-today-after-the-climb.webp).

- **The body says what today is.** It stands beside the name of the workout, with today's muscles in orange. During the workout
  the muscles start pale, and each one heats as its sets are done. The week sheet has one body for each day.
- **The ground says which moment it is.** It is cream before the workout. During it, the ground is an ember that warms with the
  sets, and when the workout is done it is at full fire. The ember and the fire are the same in both themes.
- **The first exercise is larger,** because it is the next thing to do. The others are one row each: the person with today's
  load, the load, the reps of each set and what was done last time. An arrow marks only what changes today.
- **The sentence under the name** says the same in words: "Agachamento sobe 2,5 kg hoje."
- **Bars are workouts, dots are sets.** "Semana 4 de 6" has one bar for each workout of the week. Filled is done, hollow is
  planned, and today is orange. Tap it to see the week and the block.
- **Tap an exercise** to see its last time, its record and why that load. Swap, note and skip are on the same sheet, so nothing
  depends on touching and holding. A skipped exercise stays in the list, and a tap brings it back.
- **"Ajustar" has the three changes of the day:** less time, another order, another day.
- **"Começar" slides the sheet down** until it is the sheet of Focus, and going back slides it up again. The bodies are drawn
  while the page is read or the rest runs, so both taps answer at once.
- **During a rest,** the time is the largest thing on the page, with a bar of it under it. "+30 s" works from here. Finished
  exercises get a check.
- **When the workout is done,** the page has its record or best set, its totals, what each exercise does next time, and the
  next workout.
- **The bull opens** how well Taurifer knows today's exercises, then the full profile and the settings.

What is not about today's workout waits in one card at the top of the sheet: last week, or sessions to send to a trainer. Only
one appears at a time. It can be dismissed, and it opens its own sheet. A trainer's update opens its sheet straight from the link.

## The summary

![A record, more reps, loads kept, a day below; part left for another day, the first workout, bodyweight, one result](render/24-summary.webp)

The session ended twice before: Focus had its own ending, and then a summary followed. Now there is one. The best thing of the
day is the number, over the exercise that earned it. Below it are the totals and what each exercise does next time.

- **It says what happened, in this order:** a record, an improvement, or how many workouts the week has. A day below the last
  one is not hidden and not dramatic: "Hoje pesou mais que o previsto. Já ajustei a próxima vez, para você voltar a subir."
- **Each exercise has one line,** with today's sets, how they compare and the next load. Tap it to correct a set or see its
  progress.
- **"Voltar ao treino"** appears when something was left out. Nothing closes until "Concluir".
- **What Taurifer learned** and **the reminder to save a copy** are one line each, only when they are due.

"Concluir" returns to Today, which already shows the workout as done and what comes next.

## Sharing

![Highlight, progress, numbers, the whole workout; square, over a photo, the line, the sticker with no background](render/25-share.webp)

The picture is ready when the sheet opens. Swipe for the other five. They are the app's six: highlight, progress, numbers,
whole workout, sticker and line sticker. One tap changes the background, the photo or the shape. "Ajustar" moves and resizes
the picture over the photo. The load on the card is the one that was on the bar. The sheet says what leaves the phone: "Só
esta imagem sai do seu celular."

### Where each function of Today and the summary went

| In the app | Here |
| --- | --- |
| Prescription table, verdict tally, first time | The list with loads and arrows, and the sentence over it |
| Block week, progress of the block | "Semana 4 de 6" and its bars, then the week sheet |
| Estimate explanation | "Por que essa carga", on the exercise |
| Touch and hold, row menu | A tap on the exercise |
| Choose another day, see the next one | "Ajustar", or "Próximo treino" and "Fazer outro treino" when done |
| Live card, resume, rest bar, "+30s" | The top of the page during a workout, and "Voltar ao treino" |
| Recovery week, no program | Their own sentence and, with no program, one button |
| Last week's card | One card on the sheet, then "Semana passada" |
| Trainer: update, sessions to send, code and link | A card for the sessions to send, and a sheet for each |
| Profile ring and first evidence | The bull, then a short list |
| Record, records by lift, since week 1 | The number of the day, and each exercise's line |
| Sets, load moved or reps, minutes, week | The three totals, and the bar at the top |
| Every lift, outcome and next target | "Na próxima vez" |
| First session, maintained, declined | One sentence for each |
| Finding, first solid lift, test sets | "Aprendi algo sobre você hoje" |
| Backup due | "Seu histórico fica só neste celular" |
| See the session | A tap on the exercise, or "Ver a sessão" on Today |
| Share: six cards, backgrounds, photo, editor, formats | The share sheet |

The other sections are [further down](#progress).

## When something changes

![What changed, can't do it now, done first, swapped; pain, little time, one more set, today's workout](render/10-something-changed.webp)

Today's screen puts its less common functions in two sheets and expects the lifter to know their names. Here "···" asks
one question, **"O que mudou?"**, and the lifter says what happened. Taurifer answers with a plan already worked out.

- **"Não dá para fazer este agora."** The first answer is the next exercise, with this one right after it. Under it are
  three exercises that can replace it, first the ones the lifter knows, each with its figure and its load. "Pular hoje"
  and "Ver todos", which opens the catalog, come last. When both exercises are loaded the same way and start from the same
  load, the new one keeps the load the lifter already uses, as the app does today.
- **"Algo está doendo."** It records the pain at once and suggests stopping this exercise. The lifter can swap it, go to the
  next one, end the workout or continue. "Não era nada" removes the record.
- **"Estou com pouco tempo."** Tap how many minutes are left and the sets that do not fit shrink to a point.
- **"Quero mais uma série."** The new set enters the row with its load and reps already predicted.

**These changes ask for no confirmation, because each has a way back.** The sheet keeps one quiet link, such as "Voltar
para Agachamento", "Tirar essa série" or "Voltar ao treino inteiro", until the next set is done. Only
ending early asks first, because it closes the workout.

The same sheet leads to today's workout, where exercises are dragged into another order, and to notes, bodyweight and date.

## Only when it is needed

![Typing reps, partial reps, a slow last rep, a warm-up; a paused rest, an hour idle, a set not saved, ending early](render/11-only-when-needed.webp)

The other functions have no button of their own until the moment they make sense.

- **Tap the number to type it.** The keypad takes the place of the sheet, a load is rounded to what can be loaded, and the
  dots follow the reps. The microphone is beside it. During rest, tapping the number pauses it.
- **Partial reps** are offered after the answer 0, and each one is half a dot.
- **"A última rep foi lenta?"** is asked at the end of the exercise, while the lifter rests, and can be ignored.
- **"Foi aquecimento"** appears when the set was much lighter than planned.
- **"Dois exercícios caíram na última sessão"** appears before the first set, and one tap keeps only the essential.
- **An hour without a set** changes the number to the minutes since the last one and offers to end the workout.
- **A set that was not saved** stays hollow in the row, because filled means recorded. The numbers stay on the screen.

![Changing exercise, and typing reps, frame by frame; numbers are milliseconds](render/12-change-steps.webp)

Changing exercise slides the whole floor, so one load leaves as the other arrives and they never cross. Going back slides
the other way.

## The two other progressions

![A rep total before, during and after; a heavy set, the lighter ones, and how both move up](render/19-progressions.webp)

- **Rep total.** "São 30 reps no total. Comece com 10." The dots become a grid of 30, ten to a row, and fill as the sets are
  done, so what is left is visible. After each set the sheet says it: "Faltam 19. Agora faça 10." If a set comes up short,
  another one appears, and the exercise ends when the grid is full. The load goes up when the total came within
  the planned sets with reps to spare, and stays otherwise.
- **One heavy set, then lighter ones.** "Esta é a pesada. As outras três são mais leves." During the rest that follows, the
  sheet says which plates to swap, and the swap happens on the bar. The lighter sets follow the heavy set that was done, not the
  one that was planned. When the heavy one goes up, the lighter ones go with it.

## Rest outside this screen

![The strip over the library, the rest ending there, a question waiting, the lock screen, automatic rest off](render/20-rest-elsewhere.webp)

Leaving the Focus screen turns it into a strip at the bottom of the screen that comes next, and the load travels to it. The
strip has the load, the time, the next set and "+30", with the time left along its edge. It sits above the tabs. Tapping it brings the load back to the
stage. It also says when it is time for the set, when an answer is missing and when the exercise is done.

- **Screen locked or another app in front.** The clock catches up on return. At zero there is a short two-tone sound and one
  notification, "Hora da série 2", with the load, the reps and the plates. The prototype plays the sound and draws the
  notification; it does not send one.
- **Automatic rest off.** The next set appears right after the answer, with what the last one changed. "Descansar 2:00"
  starts a rest for that set only.

## Pounds and English

![The same screens in English and in pounds](render/21-english-and-pounds.webp)

Pounds are another gym, not a conversion. The bar is 45 lb, plates go from 45 down to 2.5, stacks go by 10 with a 5 lb
add-on, and dumbbells go by 5 from 5 to 75. Each one has its own model, with its own size, thickness and engraving. The
predictions use the same strength, rounded to what that gym can load.

Every sentence has an English version in [source/phrases.txt](source/phrases.txt), one per line beside the Portuguese. The
owner has approved the sentences of Focus, Today, the summary and sharing in both languages. Two English ones came later, to
fill gaps that the test found: "{a} of {b} workouts this week." and "Since March 5." The other sections use the app's own
sentences. The few new words they needed are in [source/phrases-sections.txt](source/phrases-sections.txt) and wait for
approval. Exercise names come from the catalog. The
test opens every situation in English and fails on any text that is not in the list.

## When Taurifer does not know yet

![Both sides or one, the answer, bodyweight, the step of a stack; a manual load, old sets, a plan that does not fit, a recovery week](render/13-asks-what-is-missing.webp)

Today, when setup is incomplete, the app explains what is missing and sends the lifter to another screen. Here
**Taurifer asks for that one thing where the prediction would be**, with the keys the lifter already uses, and the
answer turns into the prediction.

- **"Os dois lados juntos ou um de cada vez?"**, whether a load was per hand or both together, and how much a stack goes
  up by are each one tap. "Mudar resposta" stays until the set is done.
- **Bodyweight** takes the place of the load, because it is the load. The plate goes on the belt after the answer.
- **"Agora não"** always works. The lifter trains without a prediction, and that first set already helps.
- **On Manual, the lifter picks the load.** The dots show the range, 10 filled and 5 hollow for "10 a 15", and nothing
  predicts the next load. "Quero previsão" turns it on, with a way back.
- **When history cannot be used, or the plan asks for a load that the gym does not have,** the line under the main sentence
  says why.

## The first time

The two guides of today become sentences that explain themselves once, in the place they are about. The first effort
question adds "Se ainda desse para fazer 2, toque 2." The first prediction says what filled and hollow dots mean. The second
rest says what "···" is for and lights the button. There are no balloons and nothing to close.

## Rest, erase and return

![The first question, the first prediction, the menu shown once, a rest it learned; erased, back after 25 minutes, yesterday's workout, one that did not open](render/14-first-time-rest-return.webp)

- **More rest.** A paused rest offers "Recomeçar o descanso". A minute after the rest ends, the sheet says how long it has
  been and offers "Descansar mais".
- **Rest that learns.** The same change on two sets in a row becomes the rest for that exercise. It says so once, and "Só
  desta vez" refuses it.
- **Ending without saving asks nothing first.** The plates come off the bar, and "Trazer de volta" puts them back. The
  workout is only deleted when the lifter leaves that screen. The reason is optional and comes already marked if they had
  said they were in pain or short of time.
- **Coming back** after a break, the next day, from another tab, from an older plan or to a workout that did not open uses
  the same sheet. It says what is safe first, and the main button is the likely choice.

![Answering the bodyweight, erasing a workout and bringing it back, frame by frame; numbers are milliseconds](render/15-answer-and-erase-steps.webp)

### Where each function of today went

| Today | Here |
| --- | --- |
| Suggested load and reps, target effort, "Por quê?" | The number, the dots, one sentence and "?" |
| Type a value, voice input | Tap the number |
| Log a set, reps left, effort in words, "Não sei" | "Feito", then one question |
| Correct a set | The pencil on the set just done, or the list of sets |
| Partial reps, slow last rep, mark a warm-up | A link that appears at that moment |
| Rest, ±30 s, pause, end | The large number, the two buttons beside it, and starting the next set |
| Rest after leaving the screen | The strip, with the same time and load |
| End-of-rest sound and notification | The same, with the plates in the text |
| Automatic rest off | The next set at once, with "Descansar 2:00" |
| Progression by rep total | The grid of reps, in as many sets as it takes |
| Heavy set and back-off sets | One sentence, and the plates to swap during the rest |
| Kilos or pounds | The plates, stack and dumbbells of that gym |
| Warm-up steps, skip warm-up, test set | The same screen, one step at a time |
| Swap, restore the original, skip, pain | "O que mudou?" and the way back |
| Add a set | "Quero mais uma série" |
| Repeat the last sets | "?", then "Fazer igual à última vez" |
| Trim after fatigue | Offered before the first set; "Estou com pouco tempo" at any time |
| Setup note, "in place of" | Under the exercise name, before the first set |
| History, record, exercise note | Tap the exercise name |
| Exercise list, reorder, hidden today | "Treino de hoje" |
| Workout notes, bodyweight, date | "Notas, peso e data" |
| Finish, finish early, idle for an hour | "Encerrar o treino", or offered after an hour |
| End without saving, and its optional reason | "Encerrar sem salvar", then "O que aconteceu?" |
| Restart the rest, rest that ran over | A link when it is paused, or a minute after it ends |
| Rest length for one exercise | The same change twice, with "Só desta vez" to refuse |
| Incomplete setup, per side or total, bodyweight | One question where the prediction would be |
| Manual load, target range | "Faça de 10 a 15 reps." and "Quero previsão" |
| Finding a first load step by step | One first set, whose load can be changed or typed |
| First-use guides | Sentences that explain themselves once |
| Recovery week | The same screen, with fewer sets and more reps left |
| Resume, recover, discard an unfinished workout | The same sheet, on the way back in |

**Decided by the owner:** skipping an exercise does not ask for a reason. Pain and little time are still recorded when that
is what the lifter said. Equipment, schedule and recovery are not, so the weekly review no longer has them for skipped
exercises.

## Progress

![The trend, strength, volume, records, the week's review, one exercise, the profile, one session only](render/30-progress.webp)

- **It opens with one sentence:** "10 de 12 exercícios subiram de carga." The picture behind it is every exercise of the block,
  leaving from the same point. The one that rose most is named.
- **Then what to do about it:** the strength of each exercise, records, what needs attention and the sets of the week.
- **Volume is a body.** Muscles are as warm as the sets they got, and each one has its count against the plan. Tap a muscle to
  see where its sets came from.
- **The review starts with the change,** if there is one: the exercise that is stuck beside the one that could replace it. The
  two weeks, the block and each exercise come after. When the block ends, it becomes the door to the next one, with every
  option of today.
- **One page for each exercise.** Today there are two, one from Progress and one from everywhere else, with different contents.
  Here it is the same page: the movement, the next load and its reason, the chart, records, sessions and notes.
- **The profile is a ring with one ray for each exercise.** The better Taurifer knows it, the longer the ray.
- With one session there is no trend, and the page says so.

## History

![The month, a session, every set, and deleting a session](render/31-history.webp)

- **The month is the page.** Filled days were trained, rings are planned, and each week ends with how many of its workouts were
  done. Swipe to change month.
- **A session has its body,** the sets with their loads, what changed since the last time, and the notes and bodyweight of that
  day, which the app only exports today.
- **Editing is the same page with every number open.** Nothing is saved before the button says so. Deleting asks first, because
  it has no way back.

## Program

![The program, fewer days, a recovery week, a link, the count of volume, a trainer's update, text, no program](render/32-program.webp)

- **The days stand side by side,** each one the body of what it trains. Touch one and it comes forward with its exercises and
  their next loads.
- **The end of the block, fewer days and a recovery week** are sheets with one question, then the change, then a yes.
- **A trainer's update shows only what changes,** old against new.

![The editor, one exercise, its rest, its load step, alternatives, a note, weeks, and adding from the library](render/33-editor.webp)

- **Editing is the same page with handles.** Tap an exercise for its three numbers. Everything else is a line that says how it is
  now and opens to change it.
- **Each touch is one step back,** and only "Concluir" puts the changes in place.
- **The library is the one of Focus,** with every figure.

## Creating a program

![Where it comes from, the goal, the days, where you train, muscles, the program proposed, pasted text, and matching exercises](render/34-create.webp)

- **One question on each page,** and the answer already moves on. The six that are needed come first. The ten that are optional
  say so, and "Montar meu treino" is always there.
- **The bodies line up as you answer.** At "Quantos dias por semana você pode treinar?" there is one for each day, and they warm
  up when the program is ready.
- **What you get is edited with the same hands** as the program you train with.
- Building by hand, a file, pasted text and an assistant lead to the same place.

## The first opening, and Settings

![The first page, a program received, an expired link, installing, Settings, rest, a backup, and choosing between two copies](render/35-first-opening-settings.webp)

- **The first page shows the real thing:** the figure, the sentence and one button. How it works, in five moments, uses pieces of
  the screens themselves.
- **A program received** shows who sent it and its days before anything changes.
- **Settings begins with what the phone keeps** and the copy that is missing. Each line says how it is now. What needs explaining
  explains itself under it.

### Where each function of these sections went

| In the app | Here |
| --- | --- |
| "Neste bloco", block week, button for the review | The sentence, the picture and the week at the top, which opens the review |
| Recent records, needs attention, sets by muscle, profile line | The same blocks, in that order |
| Strength, volume and records pages, with their filters | The same pages |
| Review: weeks, one change, causes, block, results | The change first, then the rest |
| Next block: recovery, repeat, schedule, less volume, editor | "Seu próximo bloco", on the review of a finished block |
| Exercise page and chart page | One page |
| Profile, stages, test sets, calibration | The ring, then one page for each exercise |
| Calendar, sessions, search, CSV, the book of every set | The month, the search and download buttons, "Todas as séries" |
| Session: share, edit, delete | The buttons of its page |
| Program: days, next loads, progression, volume sheet, text, link | The page of the program, and a sheet for each |
| Sending sessions to a trainer, their update, its preview | A card on the program, and the update page |
| Editor: days, sets, ranges, rest, weeks, alternatives, details, JSON, undo | The days in a row, one page for each exercise, and a sheet for each choice |
| Library, filters, preview, custom exercise | The library of Focus |
| Create: 16 questions, by hand, file, paste, assistant, matching | One page each |
| Program proposed: block, days, rest days, over time, restore | The proposal page |
| Landing, received links and their errors | The first page, and one page for each error |
| Install, transfer, recovery between two copies, app that did not open | A sheet, and pages with nothing else to touch |
| Every setting, backup, import, erase, guides, privacy | Settings |

The questions, the proposal and the text reader are examples. They show the screens, and do not run the app's generator or its
importer.

**Not carried over:** the credit for the exercise animations, because the figures are drawn here. Some of the longer texts
about privacy and install transfer, and some secondary lines of the landing page, are left out of the prototype. They would
have to return before this could ship.

## Touch, and the worst data

These screens went through [a published set of interface skills](https://github.com/emilkowalski/skills) by Emil Kowalski: motion,
gestures, interruptions, layout shift, mobile, performance and breaking the interface on purpose.

- **A finger can catch anything that moves.** A sheet or a page keeps the speed of the finger, can be stopped halfway and returned,
  and goes where the movement was going. Swiping from the left edge goes back.
- **Every button answers the press,** nothing important waits for an animation, and with reduced motion things fade.
- **Nothing moves by itself after a page loads,** not even when the font arrives.
- **A still screen does no work.** Bodies are drawn after the sheet that holds them opens, one in each frame.

![Long names, other alphabets, eight plates and eight sets, on Today, Focus, the rest and the summary; the program, its editor and Progress; a small phone](render/36-worst-case.webp)

`?treino=pior` fills the prototype with names of 80 letters, words with no space, other alphabets, 997,5 kg, eight plates and
eight sets. What broke is fixed. Three choices are left: long names end in "…", long words break without a hyphen, and a missing
session opens an empty page.

## Large text

![Today, before a set, the question, the rest, the summary, the library and Progress at 200%; Focus at 135%](render/38-large-text.webp)

The app follows the phone's text size up to 200%, and so does every screen here. `?letra=` sets it in the prototype, from 1 to 2;
without it the browser's own text size counts. At 100% nothing changed: every screen was compared with the version before, box by box
and pixel by pixel.

- **Text up to 18 px doubles. Bigger text grows less,** and the load, already 96 px, stays as it is. The order of importance stays.
- **Every word and every button stays.** What stood side by side goes on two lines, and the sheet scrolls while its button stays in
  reach. What leaves is the drawing of the weeks next to "Semana 4 de 6" on Program and, on a short phone from 150% on, the date on
  Today.
- **The number is never covered.** On Focus the picture of the load shrinks first, and leaves when there is no room for it. If that
  is not enough, the sheet gets shorter and scrolls.
- **The chip of a set that is done becomes a pencil** when its words no longer fit. The set is still one tap away.
- **The library shows two exercises in a row** instead of three, with the whole name.
- **The labels under the tabs grow less,** as they do in the app today. Hold a tab and it is drawn large; slide to see the others, and
  lift to open. Lifting anywhere else opens nothing.
- Long words get a hyphen only from 14 letters on.
- The card to share is a picture, so its text stays the same.

## Helpful at each moment

![Changing the load, fatigue, a first time, and a first prediction](render/2-helpful.webp)

- Change the load and the reps follow: "Com 105 kg, você deve aguentar 7. Pare na 6."
- Later sets account for the lifter's own fatigue: "Aqui você costuma perder 1 rep por série."
- On a new exercise it says that it does not know yet, and what the first set will give it.
- [The summary](#the-summary) says what today changed in the next workout.

## Nothing to learn or remember

- With four sets or fewer, the row of sets only informs, except for the pencil on the set just done, so the lifter cannot get
  lost between sets. With more, it also opens the list.
- Reps are corrected where they are confirmed, right after the set. If a mistake shows up later, the pencil on that set opens
  the same step.
- The reps have no buttons before the set, because the lifter only knows them afterwards.

## Limits to keep

- The tone is a quiet training partner. It never calls itself a coach, and it does not celebrate.
- A sentence appears only when the engine has the evidence for it. With little history it says so.
- The effort question never shows the predicted answer, so the prediction cannot steer it.

## Not covered yet

On Today, some variants of the trainer's update are not drawn: a shorter or longer block, a moved recovery week, an update
during a workout, and a whole new program. The same goes for more than 120 sessions to send, and nothing new to send. They would reuse
the sheets drawn here. The notice that the profile now follows other exercises is missing too.

Not checked: a real phone and a screen reader. The speed was measured on a computer with no graphics chip, where drawing
four bodies takes almost a second; a phone should be faster, and that has to be confirmed. The save failure, the second tab, the unreadable workout and the lock-screen
notification are drawn, not produced by real ones. Several numbers are examples: the lifter's history, the minutes per set and the
first loads on the catalog's exercises, which the app would compute for each person.

`source/` holds Today and the summary (`today.js`, `today-methods.js`, `today.css`), the card to share (`share-card.js`), the
other sections (`sections*`, `section-*.js`), the gestures, the worst-case data, the ruler of the rest (`rest-ruler.js`), the
layout for large text (`large-text.css`) and the tab drawn large (`tab-viewer.js`),
the scene, the camera, the body on the stage, the steps, the changes, the questions, the progressions, the strip,
the two languages and the two units, the exercise library with its mannequin and its two painters, and the object models.
The exercises page loads `source/exercises/` directly, and `node source/exercises/build.mjs` rebuilds its table after the
catalog changes. The prototype carries its own copy of the code. The renders need Blender's Python module, NumPy, Pillow and
a bold IBM Plex Sans file saved as `plex700.ttf` in the working folder.
