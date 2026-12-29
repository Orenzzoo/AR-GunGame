# AR Gun Game

Real-world laser tag through your phone cameras. Everyone joins over one phone's **hotspot** (no internet needed), points their camera at each other and shoots. Up to **20 players**.

- **Free For All**: everyone against everyone, first to N kills
- **Team Deathmatch**: Red vs Blue, any size: 2v2, 3v3, 4v4, 5v5, or uneven
- **C4 Bomb**: attackers carry a printed **C4 card**, hide it anywhere in the real world and hold PLANT; defenders must find the card and hold DEFUSE before it blows. Rounds, half-time side swap, first to N rounds.

| Lobby | AR tracking | Kill | C4 planted, defusing |
|---|---|---|---|
| ![](docs/lobby.jpg) | ![](docs/ar-tracking.jpg) | ![](docs/kill.jpg) | ![](docs/c4-defuse.jpg) |

*(Screenshots are from the built-in test camera, `?fake=1`, with bots.)*

## How it works

The camera finds **people** with an on-device AI (TensorFlow.js COCO-SSD, runs offline from the host) and draws a box, name and **health bar** on each one. You hit someone by having the crosshair anywhere on their body. To know **who** you hit, the game uses, in this order:

1. **A printed marker** on that person (black-and-white square, number 1–20, chest and back). Most reliable.
2. **Shirt colour**: everyone picks their shirt colour in the lobby. If exactly one enemy wears that colour, it's them. Works best when everyone wears a different, strong colour.
3. **Only one enemy left** (1v1, or one survivor): it's them.

If the game sees a person but can't tell who, the hit shows **"HIT · who?"** and does no damage. The phone tells the game server who was hit; the server decides damage, kills and rounds, so every phone sees the same game.

You see your gun at the bottom of the screen, with recoil, a muzzle flash and a reload animation.

It is a web app: **nothing to install on the phones**, just open a link in Chrome (Android) or Safari (iPhone).

Built to be light: no 3D engine, no images or sound files (sounds are generated), and marker detection runs in a background thread on a small picture. A **Graphics** setting (Low / Medium / High) trades range for battery.

---

## Setup (do this once)

### 1. Print the markers
Start the server (step 2), open `https://<address>/markers.html` and print. Or print from your laptop at `https://localhost:8443/markers.html`.
- One page per marker. Print **2 per player** (chest + back) plus the **C4 card**.
- Plain matte white paper, 100% scale. Keep the white border around the black square.
- Tape them flat. Bigger markers can be hit from further away.

### 2. Pick ONE device to be the host (runs the server)

The host must be on the same network as everyone. Easiest: one phone turns on its **hotspot**, everyone else (including the host laptop) connects to it.

#### Option A: a laptop (Windows / Mac / Linux)
1. Install Node.js 18 or newer: https://nodejs.org
2. In a terminal:
   ```
   git clone https://github.com/Orenzzoo/AR-GunGame.git
   cd AR-GunGame
   npm install
   ```
3. Connect the laptop to the phone hotspot, then:
   ```
   npm start
   ```
4. It prints the address (for example `https://192.168.43.57:8443`) and a QR code.
5. Windows asks about the firewall the first time: tick **Private networks** and Allow.

#### Option B: an Android phone (no laptop needed)
1. Install **Termux** from F-Droid (https://f-droid.org/packages/com.termux/). The Play Store version is outdated.
2. In Termux:
   ```
   pkg update && pkg install nodejs git
   git clone https://github.com/Orenzzoo/AR-GunGame.git
   cd AR-GunGame
   npm install
   termux-wake-lock
   npm start
   ```
3. Turn on that phone's hotspot. The address is printed (often `https://192.168.43.1:8443` or similar).
4. That phone can play too: open the address in Chrome and switch between apps. If Android kills Termux, disable battery optimisation for Termux.

iPhones can join any game but cannot host.

### 3. Every phone joins
1. Connect to the hotspot.
2. Open the address (or scan the QR code in the lobby of anyone who's already in).
3. The browser warns about the certificate, once. That's expected: the game makes its own certificate because phones only allow the camera on https.
   - **Android Chrome**: *Advanced* → *Proceed to … (unsafe)*
   - **iPhone Safari**: *Show Details* → *visit this website* → *Visit Website*
4. Type your name, tap **JOIN**, allow the **camera**.
5. Tap your **shirt colour** in the lobby (red, blue, green…). Give everyone a different colour if you can.
6. The lobby shows **your marker number**: wear that one if you printed markers. (Tap *Change marker #* if you grabbed a different sheet.)
7. Tap **Test camera & markers** and shoot at a friend: you'll see practice damage (`-22 · Ben · 78 HP`). Test mode never counts in a real game.

**Damage only counts after the host taps START.** Your friend must have joined the game too, or the game can't know who they are.

### 4. Start
The first person in is the **host** (crown). The host picks the mode and settings, can shuffle teams, and taps **START**. Players tap *Join RED / Join BLUE* for teams.

---

## Playing

| Control | What it does |
|---|---|
| **FIRE** (both sides) | Shoot. Hold for the Rifle (automatic). |
| **Weapon** button | Rifle → Pistol → Shotgun → Sniper |
| 🔍 | Zoom (Rifle 1.4x, Sniper 3x with scope) |
| ⟳ | Reload (also automatic when empty) |
| ☰ | Scoreboard |
| **PLANT / DEFUSE** | Appears in C4 mode when it's your job. Aim at the C4 card and **hold**. |

The crosshair turns **red** on an enemy and **blue** on a teammate. Hits on teammates don't count (unless the host turns friendly fire on). After respawning you have a short **spawn shield**.

| Weapon | Damage | Notes |
|---|---|---|
| Rifle | 22 | Automatic, 30 rounds |
| Pistol | 26 | 12 rounds, quick |
| Shotgun | 30–90 | More damage up close, very forgiving aim |
| Sniper | 100 | One shot, 5 rounds, 3x scope, needs precise aim |

### C4 Bomb mode
1. Each round starts with **setup time** (default 20 s): spread out, attackers decide where to plant.
2. One attacker gets the C4 (their phone vibrates: *YOU HAVE THE C4*). They carry the physical **C4 card**.
3. To plant: put the card somewhere (on a wall, a chair, the floor), aim at it, hold **PLANT** for 4 s. A 40 s timer starts and every phone beeps faster and faster.
4. Defenders must **find the card**, aim at it and hold **DEFUSE** for 7 s. Moving the camera off the card cancels.
5. Win the round: plant and let it explode, or eliminate the other team. Defenders also win if time runs out before a plant, or by defusing.
6. If the C4 carrier dies, the C4 passes to another attacker: go grab the card from your teammate.
7. No respawns during a round. Sides swap at half time.

All timings are host settings.

---

## Tips for good hits
- The first time, the phone downloads the AI (18 MB) from the host; after that it's cached. The top-left shows `AI webgl 20 ms · 2 people` when it's running.
- Strong, different shirt colours (red / blue / yellow / green) beat grey, black and white, which many people wear.
- **Light matters**: outdoors in daylight or a bright room works best. Avoid strong backlight.
- **Graphics: High** reads markers from further away; Low saves battery on old phones.
- Range is roughly **8–12 m with an A4 marker in good light** at High. That's an estimate from camera resolution, not a measurement: test it with *Test camera & markers* and adjust.
- Hold the phone **sideways** for a wider view.
- Matte paper, flat on the body. Wrinkles and glare make markers unreadable.

## Try it alone first
```
npm start                     # terminal 1
npm run bots                  # terminal 2: adds 5 bot players that shoot back and plant the C4
```
Open `https://localhost:8443/?fake=1` on the laptop: a simulated camera shows the bots' markers moving around, so you can play a full round with the keyboard (Space = fire, R = reload, Q = weapon).

## Troubleshooting
| Problem | Fix |
|---|---|
| Phone can't open the page | Same hotspot? Use the exact address the server printed, with `https://` and `:8443`. On a laptop host, allow Node in the firewall. |
| "Camera blocked" | You opened `http://`. Use `https://` and accept the certificate warning. |
| Camera permission denied | Browser settings → Site settings → Camera → allow for the address, reload. |
| Markers not detected | More light, bigger print, Graphics High, keep the white border, avoid glare. |
| A phone drops out | Keep the screen on; the game reconnects by itself and keeps your score and marker. |
| Hotspot IP changed | Restart `npm start`; it makes a new certificate and prints the new address. |

## Play safe
This is a running-around game: pick an open area, no stairs or roads, and look up from the screen. Don't bring toy guns that look real to public places.

## Project layout
```
server/server.js     HTTPS + WebSocket server, self-signed certificate, QR code
server/game.js       all game rules (modes, damage, rounds, C4), server-authoritative
public/index.html    the phone app (one page)
public/js/app.js     camera, AR overlay, shooting, HUD, lobby
public/js/detector-worker.js   marker detection in a background thread
public/js/people.js  AI person detection + shirt colour
public/js/guns.js    first-person gun drawings and animations
public/js/config.js  weapons, modes, default settings (shared by server and phones)
public/markers.html  printable markers
public/vendor/       js-aruco2 marker detector (MIT), OpenCV 4x4 dictionary (BSD), TensorFlow.js + COCO-SSD model (Apache-2.0)
test/                detection, rules and network tests; bots
```
Run all tests with `npm test`.

## Credits
Person detection: [TensorFlow.js](https://github.com/tensorflow/tfjs) and [COCO-SSD](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd) (Apache-2.0). Marker detection: [js-aruco2](https://github.com/damianofalcioni/js-aruco2) (MIT), dictionary from OpenCV (BSD-3). Two small changes to the detector so far-away markers are found are marked `AR Gun Game patch` in `public/vendor/aruco.js`.
