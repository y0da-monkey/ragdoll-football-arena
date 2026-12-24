# Good first changes

Small projects to get to know the code, easiest first. Each one says where to start, what to look out for, and
what it teaches.

## How to work

1. Run `npm run dev`, open http://localhost:5173, and keep it next to your editor. Saving a file updates the game.
2. Make one change at a time and play with it.
3. Run `npm test`. If a test fails, read its name: it tells you which rule you changed. If you meant to change it,
   change the test too.
4. Commit with a message that says what changed and why: `git commit -m "Lower gravity so that shots float"`.
5. `git push`. Two minutes later it is on the website.

Several small commits are easier to understand later than one big one, for you and for anyone reading the history.

## Changing numbers

**1. Football on the moon.** In `shared/tuning.ts`, change `GRAVITY` from -21 to -9. Jumps get high and shots
float. A few tests fail. Work out why each of them does.
*Teaches: how the simulation works, and what tests are for.*

**2. Make dribbling yours.** Under `DRIBBLE` in the same file: `jogTouch` and `sprintTouch` are how far the ball rolls
ahead, `turnSpeed` is how fast it swings round the body, `sprintSpeed` is how much the ball slows you down. Find
values you like better, and write down why.
*Teaches: tuning a game by feel.*

**3. New teams.** Names and colours are in `TEAMS` in `client/src/render/palette.ts`. The countdown says "Shoot at the
blue goal", so search for `blue` as well.
*Teaches: finding every place a change has to reach.*

## Adding something

**4. A ninth doll.** Add a name in `shared/dolls.ts` and a look in `client/src/render/looks.ts`. That is all. The menu and
the server pick it up by themselves.
*Teaches: why it pays to keep data in one place.*

**5. A new hairstyle.** Add a name to `Hair` in `looks.ts` and a case to `hair()` in `client/src/render/dollParts.ts`. Build
it from `rod`, `piece` and simple shapes, like the others.
*Teaches: 3D coordinates and shapes.*

**6. A fourth difficulty.** Add `legend` to `Difficulty` and `SKILLS` in `shared/ai/skills.ts`, then a button in
`client/src/ui/menus.ts` and one in `onlineMenus.ts`. Is it still fun if it never misses?
*Teaches: how the AI thinks.*

**7. The sound of the post.** Write a new sound in `client/src/audio/Sound.ts` and play it when the ball bounces near a
goalpost. `matchSounds.ts` gets every bounce with its position.
*Teaches: making sound from waves, and reacting to events.*

## Changing the rules

**8. Curling shots.** A spinning ball curves in the air. This is the Magnus effect: a sideways push that grows with spin
and speed. Add it to `applyDrag` in `shared/sim/Ball.ts` using the ball's `angvel()`, then let the player put spin on a
shot in `kicking.ts`. Write a test that compares a shot with spin to one without.
*Teaches: cross products and forces in a real simulation.*

**9. Penalty shoot-out.** A match that is still level after the golden goal ends in a draw. Replace that with penalties.
Start in `timeUp()` in `shared/sim/Match.ts`.
*Teaches: a match as a set of phases.*

**10. Count passes.** Add `passes` to `PlayerStats` in `shared/sim/types.ts`, count them in `keepStats()` in `Match.ts`, and
show them on the result screen in `menus.ts`.
*Teaches: following a value through the whole program.*

## Bigger projects

**11. Emotes.** A button that makes your doll wave, for everybody to see. It touches the keyboard (`Input.ts`), the
network (`BUTTONS` in `shared/net/inputs.ts`, and raise `PROTOCOL`), the player, and the animation.
*Teaches: how one button press travels from one browser to another.*

**12. Power-ups.** Every 30 seconds a spool of thread lands on the pitch. Whoever picks it up can jump twice as high for a while.
It has to be part of `Match`, of the snapshots in `shared/net/snapshot.ts`, and of the 3D view.
*Teaches: adding something new to an online game.*

**13. A second arena.** The ground plan is a list of walls in `shared/sim/arenaShape.ts`, and both the physics and the
visible walls are built from it. Try an L-shape, or a ramp in the middle.
*Teaches: planning a change that touches everything.*
