# Ragdoll Football Arena

A 3v3 football game in your browser, played by floppy rag dolls on a sewing table. Play against other
people, against AI, or in a private room with your friends.

**[Play it here](https://y0da-monkey.github.io/ragdoll-football-arena/)**

![Three rag dolls crash into each other in the centre circle](docs/images/tackle.jpg)

## The idea

Football where everybody can fall over. Running, dribbling and shooting are quick and precise, but one
good tackle turns a player into a limp doll that tumbles across the pitch before getting up again.

The pitch is a cutting mat with rulers for walls. The goals are pencils with crocheted nets, the crowd is
made of pom-poms, and the scoreboard hangs from a sewing machine. The dolls, the arena, the sounds and the
menus are all original and made by the game's own code. The game was inspired by the ragdoll football
games on Roblox and contains nothing taken from them.

| | |
| --- | --- |
| ![Main menu](docs/images/menu.jpg) | ![Lining up a shot](docs/images/play.jpg) |
| ![A goal](docs/images/goal.jpg) | ![A private room with six players](docs/images/lobby.jpg) |

## How to play

Score more goals than the other team before the time runs out. If it is level at the end, the next goal
wins. You have two teammates, and empty places are filled by AI.

- **Play** finds other people. If nobody is around, AI players fill in until somebody comes.
- **Play against AI** has three difficulty levels and works without an internet connection.
- **Create private room** gives you a code and an invite link for your friends.

| Key | What it does |
| --- | --- |
| W A S D or arrow keys | Run |
| Shift | Sprint. A little slower with the ball, and a hard bump will floor you |
| Mouse | Look and aim. Look up to lift the ball |
| Left mouse button | Kick. Hold it for a harder shot |
| Right mouse button | Pass to the teammate you look at. Without the ball: call for it |
| E | Dive tackle. If you miss, you stay down longer |
| Space | Jump |
| Q | Camera follows the ball, on or off |
| Esc | Pause |

On a phone or tablet there is a thumb stick on the left, and buttons on the right.

The ball stays at your feet until you shoot, pass, get knocked over, or somebody takes it with a dive or a
kick. Six things can knock you over: a tackle, a collision, a hard shot, a bad landing, slipping on the ball,
and flying into a wall. Standing next to the net when a goal goes in is not safe either.

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/y0da-monkey/ragdoll-football-arena.git
cd ragdoll-football-arena
npm install
npm run dev
```

Then open http://localhost:5173. For online play, start the server in a second terminal:

```bash
npm run dev:server
```

Open the game in two browser windows and press Play in both, and they will find each other.

| Command | What it does |
| --- | --- |
| `npm run dev` | The game, reloading whenever you save a file |
| `npm run dev:server` | The multiplayer server on port 8080, restarting whenever you save |
| `npm test` | 119 tests of the rules, the physics, the AI, the network code and the server |
| `npm run test:browser` | Plays the real game in up to six real browsers. Run `npx playwright install chromium` once before |
| `npm run loadtest -- 200` | Connects 200 simulated players to a server and measures how it copes |
| `npm run typecheck` | Checks the types |
| `npm run build`, `npm run build:server` | Production builds, into `dist/` |

## How it is built

| Part | Technology |
| --- | --- |
| Language | TypeScript, everywhere |
| Graphics | [Three.js](https://threejs.org) |
| Physics | [Rapier](https://rapier.rs) (WebAssembly) |
| Website | [Vite](https://vite.dev), plain HTML and CSS, hosted on GitHub Pages |
| Multiplayer | Node.js with WebSockets ([ws](https://github.com/websockets/ws)) |
| Tests | [Vitest](https://vitest.dev) and [Playwright](https://playwright.dev) |

```
shared/   The game itself, without graphics. Used by the website and by the server.
  tuning.ts   Every number that shapes how the game feels
  sim/        Players, ball, ragdolls, rules
  ai/         AI players
  net/        What is sent over the network, and prediction
client/   What you see and hear: rendering, camera, input, menus, sound
server/   Rooms, the queue, connections, and the match loop
tests/    Unit, integration and browser tests
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the pieces work together and why.
[docs/FIRST_CHANGES.md](docs/FIRST_CHANGES.md) is a list of good first things to change.

## Multiplayer

The server runs every online match itself and is the only one that decides goals, falls and results.
Browsers send button presses, never positions. To feel instant in spite of the delay, each browser also
predicts the match and quietly corrects itself when news from the server arrives.

- Private rooms with a four-letter code and an invite link, teams, and a ready check
- A public queue that starts with six people, or after 12 seconds with AI in the empty places
- If your connection drops, AI plays for you and your seat is kept for 45 seconds

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) shows how to put the website and the server online.

## Statistics

[The game in numbers](https://y0da-monkey.github.io/ragdoll-football-arena/stats.html) shows how many people visit, play, come back
and finish their matches. It counts without cookies, IDs or any other way to tell who somebody is, and everybody can
switch it off in the settings. [docs/ANALYTICS.md](docs/ANALYTICS.md) explains every number and what it cannot tell.

## Known limitations

- Tested in Chromium only: automatically, and by hand on one Windows PC. Firefox, Safari and real phones have
  not been tried yet.
- Online play was tested over the internet by machines, not yet by people.
- The server holds about 200 people on two processor cores. When it is full, Play starts a match against AI.
- Rooms live in the server's memory, so restarting the server ends the matches on it.
- There are no accounts, no chat and no ranking.
- The statistics count browsers, not people, and only reach as far as the browser remembers.
- Names are checked for swear words in English only.
- Balls and players collide as simple shapes, so a hand or a foot can sometimes pass through something.

## Who made this

Noel had the idea, wrote the brief and directs the project. Claude, an AI assistant by
Anthropic, wrote the code of the first version from that brief and from Noel's feedback while playing.
Every commit that Claude worked on says so, and [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) records what was
done when, what went wrong and what was tested.

### Credits and licences

- [Three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache 2.0),
  [ws](https://github.com/websockets/ws) (MIT) and [obscenity](https://github.com/jo3-l/obscenity) (MIT)
- Typefaces: [Bagel Fat One](https://fonts.google.com/specimen/Bagel+Fat+One) and
  [Barlow Semi Condensed](https://fonts.google.com/specimen/Barlow+Semi+Condensed) (SIL Open Font License)
- All 3D models, textures, sounds and icons were made for this game, in code

Full licence texts are in [client/public/licenses.txt](client/public/licenses.txt).
