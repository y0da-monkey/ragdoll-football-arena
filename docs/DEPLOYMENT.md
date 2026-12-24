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
| `MAX_PLAYERS` | 300 | People at the same time |
| `MAX_PER_ADDRESS` | 60 | Connections from one internet address. A whole school can share one |

**Run exactly one copy.** Rooms live in the memory of the program, so two copies would not know about each
other's rooms.

### Railway

New accounts get a trial for 30 days with $5 of credit and no card
([details](https://docs.railway.com/pricing/free-trial)).

1. On [railway.com/new](https://railway.com/new), sign in with GitHub and choose **GitHub repository**. Give access
   to this repository only.
2. Wait for the build. Railway finds the `Dockerfile` by itself.
3. In the service, open **Settings → Networking** and press **Generate Domain**.
4. In **Settings → Scale**, pick the region closest to most players, with one replica.

What it costs after the trial depends on use. A load test with 200 players used about 0.9 of a processor core,
0.4 GB of memory and 4 GB of traffic an hour. At Railway's prices in December 2026 that is roughly $0.25 for every
hour with 200 people in it, and almost nothing while nobody plays. Set a spending limit in the workspace settings.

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

### Check that it works

- `https://your-server/health` answers "Ragdoll Football Arena server is running."
- `https://your-server/status` shows players, rooms and how busy it is. `load` is the share of a processor core in
  use. Above 0.85 no new rooms are opened.
- `SERVER=wss://your-server npm run loadtest -- 50 30` plays with 50 simulated people for 30 seconds. They all come
  from one internet address, so for more than 60, raise `MAX_PER_ADDRESS` for the length of the test.

## Changing the game while people play

Pushing to `main` updates the website, and on Railway and Render also the server. The server says goodbye before
it stops, and browsers reconnect, but the matches on it are over. So push when it is quiet.

When the format of the messages changes, raise `PROTOCOL` in `shared/net/messages.ts`. People with an old page open
are then asked to reload.

## Before advertising it

- Play a few matches over real connections: Wi-Fi, a phone on mobile data, and a friend in another country.
- Try it on an iPhone and an Android phone.
- Watch `/status` during the first hours.
- The game has no visitor counter. If you want to know what an ad brings in, add one first, and mention it on the
  website if it stores anything about people.
