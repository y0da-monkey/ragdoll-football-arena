# Development log

What was done, when, and what was found out. Newest entries are at the bottom. Dates and times are those of the
commits (Dubai time, UTC+4). "Tested" only lists checks that were really run.

Version 1.0 was written by Claude, an AI assistant, from Noel's brief, in one night. That is why the first entries are
minutes apart.

## 24 December 2026, 02:01: Milestone 1, project and arena

- **Work and features:** Project set up with Vite, TypeScript and Three.js. The arena: cutting-mat pitch, ruler walls with
  cut corners, pencil goals with nets, desk lamps, crowd, sewing machine with a scoreboard.
- **Bugs found and fixed:** The calculation of which side of a wall is the outside was the wrong way round.
- **Tested:** Looked at pictures of the arena from several angles.
- **Remaining limitations:** Nothing to play yet.

## 24 December 2026, 02:08: Milestone 2, player, movement and camera

- **Work and features:** Eight rag dolls built from code and animated with formulas and springs. Running, sprinting and
  jumping with a little forgiveness on the timing. A camera that follows the mouse and avoids walls.
- **Bugs found and fixed:** Walls in front of the camera did not fade, because the 3D engine ignores transparency on
  materials that start out solid.
- **Tested:** 9 automated tests for speed, stopping, jumping, walls and players bumping into each other.
- **Remaining limitations:** No ball.

## 24 December 2026, 02:13: Milestone 3, ball

- **Work and features:** Ball physics, dribbling, charged shots, aimed passes, goals with scorer and assist.
- **Bugs found and fixed:** The doll hid the ball from the camera. The camera moved to the shoulder, the ball got bigger, and
  it shines through when something covers it.
- **Tested:** 17 automated tests, among them that no shot leaves the arena.
- **Remaining limitations:** The ball was easy to lose while dribbling. This was on purpose and turned out to be wrong, see 04:02.

## 24 December 2026, 02:22: Milestone 4, ragdolls and tackles

- **Work and features:** Players switch between a steerable body and an eleven-part ragdoll. Dive tackles, collisions, hard
  shots, slipping, bad landings and walls knock them over. They blend back to standing where they lie.
- **Bugs found and fixed:** Joint springs did nothing, because the physics engine labels ball joints as a type without
  them. Dolls that landed on their heads folded in half, until the waist and neck got hard limits.
- **Tested:** 13 automated tests, among them that nobody gets stuck anywhere after a fall.
- **Remaining limitations:** Limbs are simple shapes and can pass through thin things.

## 24 December 2026, 02:24: Milestone 5, match rules

- **Work and features:** Countdown, clock, goals, golden goal, full time, rematch, statistics for each player.
- **Bugs found and fixed:** None worth noting.
- **Tested:** 10 automated tests of the rules.
- **Remaining limitations:** After a level golden goal the match is a draw. There are no penalties.

## 24 December 2026, 02:29: Milestone 6, AI

- **Work and features:** AI players with jobs that are shared out within the team, at three levels.
- **Bugs found and fixed:** None worth noting.
- **Tested:** 11 automated tests, with full matches between AI teams at each level. Hard beats easy.
- **Remaining limitations:** AI players do not plan moves together beyond passing and getting open.

## 24 December 2026, 02:41: Milestone 7, menus, sound and polish

- **Work and features:** Menus, settings, HUD, results, generated sounds, controls for phones, and graphics that adapt to
  the speed of the computer.
- **Bugs found and fixed:** Rebounds were reported as "X hit X with the ball".
- **Tested:** Pictures of every screen on desktop and phone sizes. Sounds were checked to be present, but **nobody listened to
  them**. See 03:44 for what that led to.
- **Remaining limitations:** Not tried on a real phone.

## 24 December 2026, 03:06: Milestone 8, online multiplayer

- **Work and features:** A server that runs the matches. Private rooms with codes and links, public matches, AI in empty
  places, rematches, and getting your place back after losing the connection.
- **Bugs found and fixed:** A Wi-Fi connection that dropped silently was not noticed, so the game now treats four seconds of
  silence as a lost connection.
- **Tested:** 21 automated tests of the network code and the server with real connections. Then six real browsers in one
  private room: everybody saw everybody, a goal showed up on every screen, a dropped player and a reloaded page came back
  to the same place, and leaving handed the doll to the AI.
- **Remaining limitations:** All of this ran on one computer. Playing over the real internet has not been tested.

## 24 December 2026, 03:21: Smoother and cheaper online play

- **Work and features:** Server work for each match cut to about a third. A limit that stops new rooms when the server is busy.
- **Bugs found and fixed:** Ragdolls twitched online because corrections were applied twice. Other players jerked, because
  only their position was corrected and not their speed.
- **Tested:** 200 simulated players with real connections on one computer: 76% of one processor core, 20 updates a second for
  everybody, nobody dropped. Simulated delays from 40 to 200 ms.
- **Remaining limitations:** One server program can use only one processor core.

## 24 December 2026, 03:31: Milestone 9, testing and publishing

- **Work and features:** The game opens without internet after the first visit. Icons, a picture for shared links, licence texts,
  automatic publishing. The website went online.
- **Bugs found and fixed:** Every match left a little graphics memory behind. Name tags were one frame late. The offline copy
  did not open at first, because the browser treated the stored files as not matching.
- **Tested:** All 84 automated tests, the six-browser test, and the load test again (79%). Then the published website on a real
  Windows PC with Intel graphics: 60 frames a second on High.
- **Remaining limitations:** The multiplayer server has no home yet.

## 24 December 2026, 03:44: No more static

- **Why:** Noel played the first version and found the background loud and full of static.
- **Work and features:** All sounds made again from soft tones. One volume slider and a mute switch.
- **Bugs found and fixed:** The "crowd" was filtered noise, running all the time at -18.6 LUFS, while a hard kick only
  reached -28. It is gone.
- **Tested:** Measured the loudness of every sound. A new browser test checks for silence between sounds.
- **Remaining limitations:** The brief asked for crowd ambience. There is none until somebody finds one that sounds good.

## 24 December 2026, 04:02: The ball stays at your feet

- **Why:** Noel: the game does not feel like the player holds the ball.
- **Work and features:** Dribbling rewritten. The ball stays with the player through turns, stops, sprints and jumps, with one touch
  for each stride. Passes are aimed by the ball's real travel time, and teammates bring them under control. AI players carry
  the ball closer before they shoot, and all of them can tackle.
- **Bugs found and fixed:** In the old version, a turn at a sprint, a jump or an opponent nearby was enough to lose the ball, and
  a teammate kept only 10 of 35 test passes. Now it is 31 of 35. (The commit message says "one pass in five". That came from an
  earlier, harsher version of the test.)
- **Tested:** 98 automated tests, most of the new ones for dribbling. AI matches of three minutes end with about 12 goals on easy,
  6 on normal and 5 on hard. Sprinting straight at the goal through a normal AI team scored 21 times out of 30 at first, and not
  once after defenders learned to react.
- **Remaining limitations:** Tuned by measuring and from pictures, not by playing.

## 24 December 2026, 04:13: Play finds other people

- **Why:** Noel: the Play button should queue with other players, not AI.
- **Work and features:** A queue for public matches. It starts with six people, or after 12 seconds with AI in the empty places. Without
  a server, Play starts a match against AI and says why.
- **Bugs found and fixed:** None worth noting.
- **Tested:** 100 automated tests, and the browser test with three strangers who all press Play.
- **Remaining limitations:** The server is not hosted yet, so on the website Play still means AI.

## 24 December 2026, 04:22: Documentation

- **Work and features:** README, architecture, deployment guide, a list of good first changes, and this log, written from the commit
  history and the test results.
- **Bugs found and fixed:** None.
- **Tested:** Tried three of the suggested first changes to make sure that they work as described: moon gravity, a ninth doll and a
  fourth difficulty. Repeated the load test: 200 players use about 0.9 of a processor core. The version before the new dribbling
  measured the same at that moment, so the difference to the 76% and 79% above comes from the test computer.
- **Remaining limitations:** Not tested so far: Firefox, Safari, real phones, and playing over the real internet.

## 24 December 2026, 04:24: Rehearsing the server's move to a host

- **Work and features:** No new code.
- **Bugs found and fixed:** None.
- **Tested:** Installed and built the server in an empty folder with the same commands as the `Dockerfile`, then ran only the finished
  file. It answers, lets the game's website in, and turns other websites away. Docker itself was not available for this test.
- **Remaining limitations:** The server still needs a host.

## 24 December 2026, 04:24: The server goes online

- **Work and features:** Noel put the server on Railway. The website now connects to it, so Play finds real people. A new check
  in the Actions tab plays the published game from GitHub's machines.
- **Bugs found and fixed:** None.
- **Tested:** Over the real internet: two browsers on a GitHub machine opened the website, pressed Play, and met in the same match
  on the server (ping about 130 ms). Then 50 simulated players: 20 updates a second for each, nobody dropped.
- **Remaining limitations:** The 50 players kept a processor core 47% busy. Railway's processors are about half as fast as the
  one used for testing before, so there was only room for about 90 people.

## 24 December 2026, 06:54: Room for 200

- **Work and features:** A busy server starts a second process on another processor core. Events travel together with snapshots. The
  server uses about 130 MB less memory.
- **Bugs found and fixed:** The server could only ever use one processor core.
- **Tested:** 101 automated tests. On the real server over the internet: 200 simulated players from four machines in 40 rooms. 20.0
  updates a second for each, 99% of the gaps under 73 ms, nobody refused or dropped, processes 76% and 61% busy. The longest
  single gap was 0.9 seconds.
- **Remaining limitations:** Simulated players run about and tackle at random. Real people have not played on it yet.

## 24 December 2026, 11:17: No more stutter

- **Why:** Noel: playing against AI is laggy and stuttery, but the dribbling is fine.
- **Work and features:** A picture takes about 117 separate draw calls instead of about 310 and looks the same. Everything that can appear
  in a match is made ready when it starts. "Auto" graphics only goes down, and only when pictures are really skipped.
- **Bugs found and fixed:** "Auto" always went up to High on a 60 Hz screen, and that switch alone froze Noel's PC for 0.6 seconds. After
  that it stayed on High even with a third of the pictures late, or it switched back and forth. The first kick, fall or goal had to wait for
  the graphics card. Texts on the screen were painted again in every picture although they had not changed.
- **Tested:** 105 automated tests. The browser test now fails if anything new appears in the middle of a match, or if a picture takes more than
  130 draw calls. On Noel's PC, which has no separate graphics card, a picture took 21 to 23 ms in power-saving mode before and 12 ms right after.
  Later measurements were 16 to 24 ms, because by then Windows had slowed down the whole window, which was not visible, so they cannot be
  compared. On the development computer, a picture takes about a third less processor time, and 729 graphics commands instead of 1305. One idea
  was dropped after measuring it: drawing near things first made no difference.
- **Remaining limitations:** Measured per picture, not while somebody was playing. Players with a strong graphics card have to choose High by hand.

## 24 December 2026, 11:48: Statistics

- **Why:** Noel wants to know how many people visit and play, without collecting anything personal.
- **Work and features:** The game server counts visitors, players, returning players, sessions and matches, and a page shows them. Cloudflare Web
  Analytics is prepared for page views. A switch in the settings, and docs/ANALYTICS.md with what the numbers mean and cannot tell.
- **Bugs found and fixed:** On the first version of the page, long bars were cut off, so 110 and 210 visitors looked the same.
- **Tested:** 118 automated tests and the browser test. The Docker image was built and tried for the first time, on GitHub: it keeps its numbers when
  it restarts and does not run as root. On the live website, one visit and one match from Noel's PC were counted correctly, and 200 simulated
  players were not counted. They got 19.9 updates a second each, nobody was dropped, and the processes were 78% and 77% busy.
- **Remaining limitations:** Until the server has a volume, the numbers start again with every restart. Until there is a token, Cloudflare counts nothing.

## 24 December 2026, 11:58: The ball no longer jumps online

- **Why:** Found while looking for more stutter over Noel's connection.
- **Work and features:** Online, a late shot by somebody else now flies from where the ball was seen last.
- **Bugs found and fixed:** News of a shot arrives about 200 ms late. By then the ball is up to 6 metres away, and corrections of more than 2.5 metres were
  shown as a jump. With that delay it happened 71 times in three minutes. The older test only looked at players, not at the ball.
- **Tested:** 119 automated tests. In the same simulation there are no jumps any more, and the ball never looks faster than 46 m/s (a hard shot flies
  at up to 32).
- **Remaining limitations:** Shots by others still arrive late. Only a server closer to the players helps against that.

## 24 December 2026, 12:09: AI players no longer wait for people who stand still

- **Why:** The live check now watches the ball for jumps, and in its first trial the ball hardly moved.
- **Work and features:** AI players tackle somebody who just stands there with the ball.
- **Bugs found and fixed:** The AI player who closes in stops 0.9 metres away but only tackled from 1 metre on. In 6 of 12 test matches a person who
  did nothing kept the ball for more than 20 seconds, once for 53. Online, one person who walked away could have held up everybody.
- **Tested:** 120 automated tests. In 18 matches with idle people, nobody kept the ball for longer than 3.7 seconds. Matches between AI players are as
  before: 12.3 goals on easy, 6.3 on normal, 4.9 on hard.
- **Remaining limitations:** Somebody who does nothing still takes up a place in the team.
