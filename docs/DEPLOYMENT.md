# Putting it online

There are two parts. The **website** is a folder of files that GitHub Pages hands out for free. The
**server** is a program that has to keep running, so it needs a host of its own.

Without a server the game still works: Play and Play against AI both start a match against AI.

## The website

This repository publishes itself. Every push to `main` runs the tests and then puts the new version on
GitHub Pages, in about two minutes ([the workflow](../.github/workflows/website.yml)). The Actions tab shows
how it went.

To set it up in a copy of this repository, open **Settings → Pages** and choose **GitHub Actions** as the source.
Then change the address in four places: `og:image` in `client/index.html`, `ALLOWED_ORIGINS` in the `Dockerfile`
and in `render.yaml`, and `origin` in `tools/loadtest.ts`.

## The server

Any host that can run a Docker image or Node.js 22 and allows WebSockets will do.

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` | 8080 | Where it listens. Most hosts set this for you |
| `ALLOWED_ORIGINS` | the address of this game's website (in the Dockerfile) | Websites that may connect, separated by commas. Empty allows every website |
| `PROCESSES` | 2 | Processor cores to use at most. The second process starts when the first one gets busy |
| `MAX_PLAYERS` | 300 | People at the same time, for each process |
| `MAX_PER_ADDRESS` | 60 | Connections from one internet address, for each process. A whole school can share one |
| `STATS_DIR` | the volume, on Railway | Folder for the [statistics](ANALYTICS.md). Without one they start again with every restart |

**Run exactly one copy** (one "replica" or "instance"). It starts more processes by itself, but two copies would not know
about each other's rooms.

### Railway

New accounts get a trial for 30 days with $5 of credit and no card
([details](https://docs.railway.com/pricing/free-trial)).

1. On [railway.com/new](https://railway.com/new), sign in with GitHub and choose **GitHub repository**. Give access
   to this repository only.
2. Wait for the build. Railway finds the `Dockerfile` by itself.
3. In the service, open **Settings → Networking** and press **Generate Domain**.
4. In **Settings → Scale**, pick the region closest to most players, with one replica.
5. In **Settings → Deploy**, turn on **Serverless**. The server then sleeps after about ten minutes without players and
   costs nothing until the next visitor opens the website
   ([details](https://docs.railway.com/deployments/serverless)).

On 24 December 2026, 200 simulated players on four machines joined 40 rooms on this server over the internet. Everybody
got all 20 updates a second and nobody was refused or dropped. The two processes were 76% and 61% busy, and the traffic
was about 4 GB an hour. At Railway's prices at the time that is roughly $0.25 for every hour with 200 people in it, so the
$5 of the trial last about 20 such hours. Set a spending limit in the workspace settings before you add a card.

**When the trial ends** (after 30 days, or when the $5 are used up), Railway stops the server. To go on for free, choose the Free
plan on the [plans page](https://railway.com/workspace/plans) and press **Redeploy**. It allows one processor core and half a gigabyte
of memory, so set the variable `PROCESSES` to 1 there. That is enough for about 90 people. For more, there is the Hobby plan.

#### Keep the statistics

The server counts players and matches ([what exactly](ANALYTICS.md)). To keep the numbers when it restarts, it needs a
place to write them down, which Railway calls a volume:

1. Open the project, right-click the empty area around the service and choose **Volume**.
2. Pick the game server as the service to connect it to, and enter `/data` as the mount path.
3. Press **Deploy** to apply the change. The server restarts once.

The yellow notice on the [statistics page](https://y0da-monkey.github.io/ragdoll-football-arena/stats.html) is then gone. With a
volume the server is away for a few seconds longer whenever it is updated. If the trial ends and you choose no plan, Railway
deletes the volume after 30 days. On the Free plan it stays.

### Render

The free plan costs nothing and asks for nothing, but it is slow (a tenth of a processor core, so about 25 players)
and falls asleep after 15 minutes without visitors. The next visitor waits about a minute. Good for playing with
friends.

On [render.com](https://render.com), choose **New → Blueprint** and pick this repository. The settings come from
[`render.yaml`](../render.yaml).

### Tell the website where the server is

The address is in [`website.yml`](../.github/workflows/website.yml), after `VITE_SERVER_URL`. It starts with `wss://`. Change
it there and push. To try another server without a commit, set the repository variable `SERVER_URL` instead (**Settings →
Secrets and variables → Actions → Variables**), then **Actions → Test and publish the website → Run workflow.**

The menu then says how many people are playing.

### Website statistics with Cloudflare

Cloudflare Web Analytics is free and shows page views, countries, devices and where visitors come from. The code for it is
built in and waits for a token:

1. Make a free account on [dash.cloudflare.com](https://dash.cloudflare.com), open **Web Analytics** and choose **Add a site**.
2. Enter the hostname `y0da-monkey.github.io` and press **Done**.
3. Cloudflare shows a piece of code. Only copy the token in it, the letters and numbers after `"token":`. It is not a secret,
   because every visitor's browser gets to see it.
4. On GitHub, open **Settings → Secrets and variables → Actions → Variables** and add a variable called `CLOUDFLARE_TOKEN` with it.
5. **Actions → Test and publish the website → Run workflow.** The first numbers appear a few minutes after the next visit.

### Check that it works

- `https://your-server/health` answers "Ragdoll Football Arena server is running."
- **Actions → Check the live game → Run workflow** lets two browsers meet on the real server and then sends 200 simulated
  players. The results appear as notices on the page of the run. It uses the address in `live-check.yml`.
- `https://your-server/status` shows players, rooms and how busy each process is. A `load` of 1 means that a processor core
  is fully used. Above 0.85 a process opens no new rooms.
- `SERVER=wss://your-server npm run loadtest -- 50 30` plays with 50 simulated people for 30 seconds. They all come
  from one internet address, so for more than 60, raise `MAX_PER_ADDRESS` for the length of the test.

## Changing the game while people play

Pushing to `main` updates the website, and on Railway and Render also the server. The server says goodbye before
it stops, and browsers reconnect, but the matches on it are over. So push when it is quiet.

Railway can also be told to only restart the server for changes that matter to it. In the service, open **Settings → Build →
Watch Paths** and add `/server/**`, `/shared/**`, `/Dockerfile`, `/package.json` and `/package-lock.json`
([details](https://docs.railway.com/builds/build-configuration)). A new colour or a corrected text then ends nobody's match.

When the format of the messages changes, raise `PROTOCOL` in `shared/net/messages.ts`. People with an old page open
are then asked to reload.

## Before advertising it

- Play a few matches over real connections: Wi-Fi, a phone on mobile data, and a friend in another country.
- Try it on an iPhone and an Android phone.
- Watch `/status` during the first hours.
- Look at the [statistics page](https://y0da-monkey.github.io/ragdoll-football-arena/stats.html). If it shows a yellow notice, add the
  volume first, or the numbers from your ad are gone with the next restart.
