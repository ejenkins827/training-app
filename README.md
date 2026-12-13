# Lift: personal strength-training app

A one-person, offline-first training app that lives on your iPhone home screen. Opening it shows one big **Start** button; it fills in the weights, counts the rest, and decides what goes up next time. All data stays on the phone.

**App address (after deploy):** https://ejenkins827.github.io/training-app/

## Install on iPhone

1. Open the app address above in **Safari** (it must be Safari).
2. Tap the **Share** button (square with an up arrow), then **Add to Home Screen**, then **Add**.
3. Open it from the home-screen icon from now on. It works in airplane mode after the first open.

Updates arrive automatically the next time you open the app with a connection.

**Back up** now and then: Settings → Export backup → save to Files or iCloud Drive. Deleting the home-screen icon deletes the data.

## What's in this version (MVP)

- Home: Start next workout (A/B alternate, no matter which day), weekly ring (x/3), week streak, Express and "I'm wiped" options, quick gym switch, home floor workout (streak only), one-tap dog-walk log.
- Workout: pre-filled weight and reps, warm-up set, rest timer (sound at the end), Easy/Right/Hard per set, coach-feedback flags per exercise, Switch to Express any time, and resume after closing the app.
- Pair up sets (toggle on the start screen, off each time): for a quiet gym, alternates two non-competing exercises one set at a time with one shared rest (90 s) after each round. Pairs: A chest press + cable row, goblet squat + dead bug; B assisted pull-up + DB press, leg press + Pallof press, back extension + cable crunch. Everything else stays straight sets; progression and ratings are per exercise as usual.
- Progression engine (below), exercise library with plain-language descriptions, per-gym hex bar weight, MRI-cleared toggle, safety card, JSON export and import.

Bonus modules: Balance, Power (unlocks week 5), Mobility and Arms, offered after each gym workout and from the home screen; streak only, with their own progression.

Sharing: 📤 after each workout and "Share my week" on the home screen send a text (weights, reps, what went up, coach notes) through the iPhone share sheet. Change who it says hi to in Settings.

Protein: home-screen counter (today vs target), editable one-tap food buttons, "+ grams", and a morning "Yesterday: Yes / Close / No?" only when yesterday wasn't fully tap-logged. Included in the weekly share.

Coming next, in order: daily check-in (sleep, headache, walk minutes), measurements and body fat, progress charts, share image card, travel mode, reminders, rowing picker, photos, week-12 retest.

## Changing the program

Everything lives in **`src/data/program.json`**, so you don't need to touch any code. Edit it on github.com (open the file, tap the pencil ✏️, then **Commit changes**). The app rebuilds and updates itself in about 2 minutes.

| To change… | Edit… |
|---|---|
| Sets / rep range of an exercise in A or B | `workouts.A.items` / `workouts.B.items` → `sets`, `repRange` |
| Swap an exercise | the `exercise` id in a workout item (must match an `id` in `exercises`) |
| How much weight goes up | the exercise's `increment` (and `bigIncrement` for "Too easy" jumps) |
| Starting weight | `startLoad`, or `"userSetsWeek1": true` + `suggestedStart` |
| Descriptions / cues / video | `description`, `cues`, `purpose`, `video` (paste a URL) |
| Rest, gap rule, lighter week, warm-up % | `rules` |
| Paired-set pairs / shared rest | `workouts.A.pairs`, `workouts.B.pairs` / `rules.pairRestSeconds` |
| Bonus modules (exercises, sets, unlock week) | `plusModules` |
| Phase lengths, RPE text, 6–8 rep range | `phases` (`mainLiftRange`; exercises with `"main": true` use it) |

The tests check the file after every change: if something is mistyped, the GitHub "Actions" tab shows a red ✗ and the live app is left unchanged.

## How progression works

- **Double progression.** Every exercise has a rep range (e.g. 8–10). When all working sets hit the target and none was rated **Hard**, the target goes up 1 rep. At the top of the range, the weight goes up (+5 lb upper body and carries, +10 lb deadlift and leg press) and reps reset to the bottom.
- **Assisted pull-up** goes the other way: progress = 5 lb *less* assistance.
- **Bodyweight** moves go up by reps, then the app suggests a harder version.
- **Hard / Too hard:** same weight next time. Two sessions in a row: about 10% lighter.
- **Too easy:** the end screen *offers* a bigger jump; it's never forced.
- **Pain:** weight held, with a note to stop, swap or skip.
- **Changed the weight yourself?** That becomes the new starting point.
- **Gap of more than 7 days:** next session at 80%, the one after at 90%, then back to normal. No progression changes during those sessions.
- **Lighter sessions** ("I'm wiped", week 7): 2 sets each; progression paused.
- **Phases** count only weeks you trained: weeks 1–4 Learn (RPE 5–6), 5–8 Build (RPE 6–7), 9–12 Strengthen (main lifts 6–8 reps, RPE 7, or 8 with the MRI-cleared toggle).
- **Streak** counts weeks with any activity (any session or a logged walk). The current week never breaks it before it's over.

## For developers

```
npm install
npm run dev      # local dev server
npm test         # engine + data tests (Vitest)
npm run build    # production build to dist/
```

Stack: Preact + TypeScript + Vite, `vite-plugin-pwa` (offline service worker), IndexedDB via `idb`. Pushing to `main` runs the tests and deploys to GitHub Pages (`.github/workflows/deploy.yml`). Icons: `node scripts/make-icons.cjs` (needs Playwright).

No accounts, servers, analytics or trackers. Health data never leaves the device.
