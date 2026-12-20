# Game Design: Neon Breakout

## Decision

The game to build is **Neon Breakout**, a browser-based brick breaker
built with HTML5 canvas and vanilla JavaScript, delivered as a single
self-contained page with no build step or external dependencies.

## Why this game

- Fits the working rules in `TASKS.md`: small scope, easy to grow in
  focused steps, and no secrets or credentials involved.
- Has a natural path for every remaining backlog item:
  - **Build the game**: paddle, ball, and brick grid on a canvas.
  - **Scoring and progression**: points per brick, combos, levels with
    faster balls and tougher layouts, high score in `localStorage`.
  - **Improve the visual design**: dark background with neon-glowing
    elements and particle effects.
  - **Add automated game tests**: pure game logic (physics, collisions,
    scoring, level generation) can live in its own module, separate
    from rendering, so it can be unit tested headlessly.

## Core gameplay

- The player moves a paddle along the bottom of the screen using the
  mouse, touch, or arrow keys.
- A ball bounces off the walls, the paddle, and a grid of bricks.
- Each brick takes one or more hits to destroy and awards points.
- Letting the ball fall past the paddle costs a life; the game ends when
  all lives are lost.
- Destroying every brick completes the level and starts the next one.

## Scoring and progression

- Points per brick, scaled by brick toughness and level number.
- Combo multiplier for destroying several bricks between paddle hits.
- Each level increases ball speed and introduces denser or tougher
  brick layouts.
- The high score is persisted in `localStorage`.

## Visual direction

- Dark background with neon-glowing bricks, paddle, and ball.
- Particle burst when a brick is destroyed.

## Planned structure

- `index.html` - the game page
- `js/game.js` - game loop, input handling, and rendering
- `js/logic.js` - pure, testable game logic
- `tests/` - automated tests for the pure logic

## Out of scope for now

- Sound effects, power-ups, and multi-ball modes. These can be added
  later as separate small tasks.
