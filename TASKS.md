# Project backlog

## Goal

Increase the autonomy of this repository while building
and continuously improving an interesting HTML game.

## Working rules

- Keep changes small and focused.
- Add or update tests when changing behavior.
- Never store secrets or credentials in the repository.

## Tasks

- [x] Decide on the game to build (Neon Breakout; see `DESIGN.md`)
- [x] Build the game (`index.html`, `js/game.js`, `js/logic.js`)
- [x] Add scoring and progression (points per brick, combo multiplier, levels, `localStorage` high score)
- [x] Add automated game tests (`node tests/run-tests.js`; no framework needed)
- [x] Improve the visual design (drifting starfield, event-driven screen shake, ball trail, pulsing paddle/hint/title glows; all in `js/game.js` and `index.html`)
- [x] Further visual polish (brick spawn/destroy animations, CRT scanlines, particle variety; mostly `js/game.js` and `index.html`, plus an `x` coordinate on `life-lost`/`game-over` events in `js/logic.js` so effects know where the ball fell)
- [ ] Add sound effects
- [ ] Add power-ups and multi-ball modes
- [ ] Run the logic tests in CI on every push

## Notes

- Open `index.html` to play; there is no build step and no dependencies.
- All game rules live in `js/logic.js` (pure, headless-testable);
  rendering, input, effects, and the high score live in `js/game.js`.
- Visual effects are presentation-only and are driven from the logic
  event queue, so they never require changes to the tested rules.
- The CRT scanline/vignette overlay is plain CSS in `index.html` with
  `pointer-events: none`, so input still reaches the canvas underneath.
