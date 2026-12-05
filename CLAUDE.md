# Notes for Claude working on this repo

## Owner's standing preferences
- **Merge automatically:** after `npm test` and `npm run build` pass, fast-forward `main` to the work branch and push; the GitHub Action deploys. Report when it's live. Never ship with failing tests.
- **Dates shown to the user** use GDocP-style DD-MMM (e.g. 05-Dec); add the year (05-Dec-2026) only where it's needed.
- **Tone:** vibrant, joyful, a little sass and pride (🌈 💅 ✨), with no assumptions about anyone's sexuality. Working labels (✓ Done, Next) stay plain.
- **Progression:** the app progresses on how sets are rated. If the user raises a weight mid-session, that becomes the base and the normal increase still applies.
- **Week:** Monday to Sunday.

## Project facts
- Single user, iPhone home-screen PWA at https://ejenkins827.github.io/training-app/. All data stays on the device (IndexedDB); there is no server, analytics or tracking.
- Program, rules and exercise text live in `src/data/program.json`; the logic is in `src/engine/`, with tests in `tests/`.
- Gym sessions (A/B) drive rotation, the weekly 3, program weeks and the gap rule. Home (`H`) and bonus modules count toward the streak only. Home never changes progression.
- Machine and cable exercises (`"machine": true`) keep their progression per gym.
- The roadmap is in README.md ("Coming next").
