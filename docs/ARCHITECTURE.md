# How it works

This document explains the big decisions. The code explains the details: every file starts with what it is
for, and comments say why something is done, not what.

## One match, three places

The heart of the game is the class [`Match`](../shared/sim/Match.ts). It knows the rules, the players, the
ball and the physics, but nothing about graphics, sound, keyboards or networks. You give it the buttons each
player presses, call `step()` sixty times a second, and read what happened.

```mermaid
flowchart LR
  subgraph Browser
    I[Keyboard, mouse, touch] --> S[Session]
    S --> V[3D view, sound, HUD]
    S -. offline .-> M1[Match + AI]
    S -. online .-> P[Predictor with its own Match]
  end
  subgraph Server
    R[Room] --> M2[Match + AI]
  end
  P -- "buttons, 30 packets a second" --> R
  R -- "snapshots, 20 a second" --> P
```

That one class runs in three places:

1. **In your browser when you play offline.** `OfflineSession` steps a `Match` together with AI players.
2. **On the server for every online match.** `Room` does the same, with buttons that arrive over the network.
3. **In your browser when you play online,** as a copy that runs slightly ahead of the server (see below).

So offline and online play by exactly the same rules, and the rules can be tested without opening a browser.
The rest of the client only talks to a `Session` and does not know which kind it is.

## The simulation

Everything runs in fixed steps of 1/60 second, no matter how fast the screen is. Drawing happens in between:
[`MatchView`](../client/src/render/MatchView.ts) remembers the last two steps and blends between them. A fixed
step makes the physics behave the same on every computer, which online play depends on.

### Two bodies per player

A ragdoll cannot be steered well, and a steerable character does not fall well. So each
[`Player`](../shared/sim/Player.ts) has two bodies and uses one at a time.

- **On their feet** a player is a single upright capsule. The code sets its speed directly, which keeps the
  controls crisp.
- **Knocked over** the capsule is switched off and a [`Ragdoll`](../shared/sim/Ragdoll.ts) takes over: eleven
  bodies, held together by hinges and ball joints with a bit of springiness, the "stuffing". When it has
  settled, the capsule comes back where the hips are, and the view blends from the lying pose to standing.

The ragdoll only exists while it is needed, because the physics engine spends time on every body.

### Dribbling

[`possession.ts`](../shared/sim/possession.ts) decides who has the ball. Whoever gets to a loose ball first has
it and keeps it until they kick it, fall over, or an opponent takes it with a dive or a kick.

The ball is never glued on. It stays a normal physics object, and each step the player's feet push it towards
where it should be: in front, at the right foot. That spot moves forwards and back once per stride, so the ball
gets a visible touch each time the right foot swings. Position is worked out as an angle and a distance around
the player instead of a straight line. In a sharp turn the ball therefore swings round the body and not
through it.

An earlier version only gave the ball a weak push. It was closer to real physics and felt worse: players lost
the ball in ordinary turns, and a teammate kept only 10 of 35 test passes. Now it is 31 of 35.

### Falling over

[`contacts.ts`](../shared/sim/contacts.ts) runs after each physics step and checks what can floor a player:
tackles, collisions, fast balls, landing on the ball, bad landings and hitting a wall. Each one compares a
speed with a limit from [`tuning.ts`](../shared/tuning.ts).

## AI players

AI players press the same buttons as people. They cannot run faster or kick harder.

- [`TeamPlan`](../shared/ai/TeamPlan.ts) gives each team member a job five times a second: chase the ball, get
  open or mark, or guard the goal. Without it, all three run after the ball.
- [`Brain`](../shared/ai/Brain.ts) turns the job and the situation into buttons: shoot, pass, dribble round
  someone, tackle, block a shot.
- [`skills.ts`](../shared/ai/skills.ts) holds what separates the levels: reaction time, aim, how often they
  think, and how eager they are. An easy bot sees the ball where it was 0.4 seconds ago.

## Online play

### The server decides

Browsers send what is pressed, seven bytes per step, and never where anybody is. The worst a cheater can do is
press buttons. The server checks every message, limits how many it accepts, and ignores anything malformed.

### Hiding the delay

News from the server is always a little old. [`Predictor`](../shared/net/Predictor.ts) hides that:

1. Your own buttons act on your copy of the match at once.
2. Everyone else is assumed to keep doing what they were last seen doing.
3. A snapshot arrives and says how things really were a moment ago. The copy jumps back to that moment and
   replays the buttons you pressed since.
4. If the result differs from what is on screen, the difference is not shown as a jump. It melts away over
   about a quarter of a second. When somebody else shoots, that can be several metres, because the news is a
   fifth of a second old. Only the line-up for a kick-off is sudden.

Goals, falls and results are never predicted. They wait for the server, because taking back a goal would be
worse than showing it a tenth of a second late.

### Small messages

A snapshot is the whole match in about 200 to 500 bytes: positions to 2 mm, speeds, timers, and the limbs of
whoever is limp, with each rotation packed into 32 bits. That comes to about 6 kB per second for each player.

### When things go wrong

- A connection that goes quiet for four seconds is treated as dead, and the browser reconnects by itself.
- Without news from a player for three seconds, AI takes over their doll. The seat stays theirs for 45 seconds,
  even if they reload the page.
- When the server is busy more than 85% of the time it opens no new rooms. A clear "full" for a few people is
  better than a slow match for everybody. The Play button starts a match against AI in that case.

### More than one processor core

A Node.js program can only use one processor core. [`helpers.ts`](../server/helpers.ts) lets a busy server use more: it
starts the same program again and hands new connections over to it. Rooms live in the memory of one process, so
people who belong together have to end up in the same one. The first letter of a room code says which one it is. For
strangers it is simpler: everybody goes to the first process that still has room.

### Statistics

The server counts online matches where they happen, in [`Room`](../server/Room.ts). What it cannot see, such as matches against
AI, browsers report as plain counter names ([`analytics.ts`](../client/src/analytics.ts)). [`Stats`](../server/Stats.ts) adds
everything up per day and writes it to a file a few seconds later. [ANALYTICS.md](ANALYTICS.md) says what each number means.

## The look

All models are built from simple shapes in code ([`render/`](../client/src/render)), and textures are painted
onto canvases. That keeps the download small, avoids licence questions, and means a colour or a hairstyle is
one line to change. Colours come from [`palette.ts`](../client/src/render/palette.ts). Dolls are animated by
formulas and springs in [`dollAnimator.ts`](../client/src/render/dollAnimator.ts) rather than recorded clips.

In the menus a dashed line of stitching means "you can press this".

### Keeping it smooth

At 60 pictures a second there are 16.7 milliseconds for each one. A laptop without a separate graphics card has
little to spare, so:

- **Few things to draw.** Every object costs time, however small it is. A doll is one shape with eleven bones, and
  whatever never moves on its own is joined with its neighbours. The browser test fails if a picture takes more
  than 130 separate draw calls.
- **Nothing new in the middle of a match.** The first time something is shown, the graphics card has to get it
  ready, and the game stops for that long. So [`Stage.prepare`](../client/src/render/stage.ts) draws everything once
  when a match starts, hidden things too.
- **"Auto" graphics only goes down.** [`StutterWatch`](../client/src/render/StutterWatch.ts) counts skipped pictures. If
  more than one in ten is missing, the picture gets simpler. An earlier version also went back up. On some laptops it
  would have switched back and forth all the time, and each switch stops the game for a moment.

Sounds are soft tones made in [`Sound.ts`](../client/src/audio/Sound.ts). There are no audio files.

## Decisions and their price

| Decision | Instead of | Why | Price |
| --- | --- | --- | --- |
| One shared `Match` for everything | Separate offline and online versions | One set of rules, testable without a browser | The server has to run the same physics engine |
| Swap capsule and ragdoll | A ragdoll that balances itself | Predictable controls | The switch has to be hidden with a blend |
| Predict and correct | Showing only what the server says | Your own player reacts at once | The most complicated part of the code |
| WebSockets | WebRTC | Works everywhere and is much simpler | One lost packet delays the ones behind it |
| Everything in code, no model files | Blender and glTF | Small, original, easy to change | Complex shapes would be hard to make |
| Plain HTML and CSS for menus | React | Little to learn, little to load | Updating the screen is done by hand |
| Counting on our own server | Google Analytics | No cookies, no IDs, nobody to ask for permission | Fewer details, and browsers could lie |
| Rooms in the memory of one machine | Several machines and a database | Simple and cheap | A restart ends matches, and one machine is the limit |

## Where to change what

| I want to change... | Look in |
| --- | --- |
| Speed, gravity, shot power, how sticky the ball is | `shared/tuning.ts` |
| The rules of a match | `shared/sim/Match.ts` |
| What knocks players over | `shared/sim/contacts.ts` |
| How clever the AI is | `shared/ai/skills.ts`, `shared/ai/Brain.ts` |
| Dolls, hair and faces | `client/src/render/looks.ts`, `dollParts.ts` |
| The arena | `shared/sim/arenaShape.ts`, `client/src/render/arena.ts`, `props.ts` |
| Menus and their texts | `client/src/ui/` |
| Keys | `client/src/input/Input.ts` |
| What is sent over the network | `shared/net/` (raise `PROTOCOL` when the format changes) |
| What gets counted, and the statistics page | `shared/net/statistics.ts`, `client/src/analytics.ts`, `client/src/stats/` |
