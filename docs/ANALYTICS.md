# Statistics

How many people look at the website, how many of them play, and what these numbers cannot tell.

## Where to look

| Question | Place |
| --- | --- |
| How many people play? Do they come back? Do they finish their matches? | [The statistics page](https://y0da-monkey.github.io/ragdoll-football-arena/stats.html). Nothing links to it, but anyone who knows the address can open it. It only shows sums |
| How many page views? From which websites and countries, on which devices? | [Cloudflare Web Analytics](https://dash.cloudflare.com/?to=/:account/web-analytics), once it is [set up](DEPLOYMENT.md#website-statistics-with-cloudflare). Only for whoever owns the account |

The server hands out the same sums at `https://your-server/stats`, for anybody who wants to work with them.

## What each number means

A **visitor** opened the website. A **player** started a match. The page keeps the two apart.

| Number | Goes up by one when | Counted by |
| --- | --- | --- |
| Visitors | a browser opens the website for the first time that day | the browser |
| Players | a browser starts its first match of the day | the browser |
| Returning players | that player has played on an earlier day. "Came back for the first time" means it is their second day | the browser |
| Game sessions | the first match starts after the page was opened. Ten matches in a row are one session | the browser |
| Matches played | a match starts, whether or not it is finished. An online match counts once, however many people are in it | the browser against AI, the server online |
| Matches completed | a match reaches full time | the same |
| Online matches joined | a person plays in an online match, from the start or later. Coming back after a lost connection does not count again | the server |

Over several days, visitors and players are added up day by day: somebody who comes on three days counts three times.
"For the first time" counts everybody once, so under "All" it is the number of different browsers so far.

## Counting people without knowing them

To count somebody once a day, something has to remember that they were counted already. Here that is their own
browser. It keeps four things: the last day it opened the website, the last day it played, and how many such days
there have been. None of that is sent. The server only hears which counters go up, for example:

```
players,cameBack,sessions,aiStarted
```

It adds one to each of them for that day, and that is all it ever stores.

- No names, e-mail addresses, IDs, cookies or locations.
- Like every server, it sees the internet address of whoever connects. It uses it to limit how much one address can
  send, keeps it in memory only, and never next to a number.
- Cloudflare says that its script stores nothing in the browser and recognises nobody
  ([details](https://developers.cloudflare.com/web-analytics/)). Room codes are not passed on.
- **Settings → Count me in the statistics** switches everything off, Cloudflare included. So does a browser that sends
  "Do Not Track" or "Global Privacy Control". Such players are left out of the online numbers too.
- The automatic tests of the live game are not counted either.

**Why not Google Analytics?** It gives every visitor an ID in a cookie and sends what they do to Google. In many countries
that needs a question first ("Accept cookies?"), and people who say no are missing. The game only has to know how many,
so it counts by itself, on the server it already has.

## What the numbers cannot tell

- **A browser is not a person.** Somebody with a phone and a laptop is two visitors. A family sharing a computer is one.
- **Browsers forget.** After deleting browser data or in a private window, a returning player looks new. Safari even forgets by
  itself after seven days of use without a visit to the game. So there are really more returning players than shown, and
  fewer new ones.
- **Some reports get lost,** for example when somebody plays without internet or closes the page before a sleeping server
  has woken up. Read all numbers as "at least this many".
- **Browsers can lie.** The server only takes reports that say they come from the game's website, and not too many from
  one address, but a determined person can still fake some. The online numbers are safer, because the server sees those
  matches itself.
- **Cloudflare counts differently.** Its "visit" is a page view that comes from another website or a typed address, and it
  does not know different visitors at all. Many ad blockers also block its script. Its numbers will not match "Visitors".
- **Ads and players are not connected.** You can see that more people played on the day of an ad, not who came through it.
- **Days begin at midnight UTC,** which is four in the morning in Dubai.
- **Without a volume, everything is forgotten** when the server restarts. The page says so in yellow. See
  [Keep the statistics](DEPLOYMENT.md#keep-the-statistics).
