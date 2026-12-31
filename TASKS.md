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
- [ ] Improve the visual design (baseline neon look is in; next: background effects, screen shake, smoother animations)
- [ ] Add sound effects
- [ ] Add power-ups and multi-ball modes
- [ ] Run the logic tests in CI on every push

## Notes

- Open `index.html` to play; there is no build step and no dependencies.
- All game rules live in `js/logic.js` (pure, headless-testable);
  rendering, input, and the high score live in `js/game.js`.
