# Beam Remote

Stream your whole Windows PC or Mac to any web browser (phone, tablet, laptop, another computer) and control it with mouse, keyboard or touch, at home or from anywhere. Only people with your password (and two-step code, if you turn it on) can connect.

## Download

Get it from the [**releases page**](https://github.com/AncientRemain/remoteweb/releases/latest). There is one file for each kind of computer:

| Your computer | File |
| --- | --- |
| **Windows** 10 or 11 | `Beam-Remote-Windows-….exe` |
| **Mac**, Apple or Intel chip, macOS 13 or newer | `Beam-Remote-Mac-….dmg` |

Install it on the computer you want to use from elsewhere. The phone, tablet or laptop you connect with only needs a web browser.

### On Windows

Open the file and press **Install**. It installs for your Windows account only (no admin needed), with Start menu and Desktop shortcuts. After that it keeps itself up to date (see "Updates").

Windows may say "Windows protected your PC" because the app isn't code-signed. Click **More info → Run anyway**.

### On a Mac

1. Open the file and drag **Beam Remote** onto **Applications**. Then open it from Applications.
2. macOS stops it ("Beam Remote" Not Opened), because Beam Remote has no paid Apple certificate. Click **Done**, not Move to Trash. Then open **System Settings → Privacy & Security**, scroll down to **Security** and click **Open Anyway**. This is needed once per version.
3. After the first setup, Home shows two permissions the app needs: **Screen Recording** (to show the screen) and **Accessibility** (to use the mouse and keyboard). Press **Open System Settings** for each and turn Beam Remote on, then quit and reopen it.
4. When the first device connects, macOS asks about sound: click **Allow**. Sound needs macOS 14.2 or newer.

Newer versions of macOS ask about screen recording again about once a month. The Mac version is new, and these don't work on a Mac yet: restarting and sleeping from the stream page, game controllers, the privacy screen, muting the Mac's speakers, profiles that switch with the app in front, and updates that install by themselves (the app tells you when there's a new version).

## First run (about 5 minutes)

1. **Choose a password.** The setup wizard asks for one. Nothing can connect until it's set.
2. **Pick a quality.** "High" (1080p, 60 fps) is a good start. You can change it any time, even mid-stream.
3. **Decide how to connect from outside your home:**
   - **One-click link (easiest).** A free Cloudflare quick tunnel gives you an `https://….trycloudflare.com` link that works anywhere. No router changes, no account. The app downloads Cloudflare's `cloudflared` tool the first time. The link changes each time it starts; the app always shows the current one, and the tray icon has "Copy remote link".
   - **Your own domain (permanent link).** See "Using your own domain" below.
   - **Tailscale (most private).** Install Tailscale on the PC and on your phone, signed in to the same account. Use the `http://100.x.x.x:8420` link shown on Home. Nobody else can reach it.
   - **Port forwarding (advanced).** Forward the port on your router and turn on HTTPS in App & updates.
4. **Connect.** Open a link from Home (or scan its QR code with your phone) and sign in.

The **Setup guide** page in the app has a checklist that ticks itself off, plus fixes for common problems.

## Using your own domain

Get an address like `https://pc.yourname.com` that never changes and has a real HTTPS padlock. It goes through Cloudflare's free tunnel, so there's nothing to change on your router.

1. Add your domain to a free Cloudflare account and point its nameservers to Cloudflare (Cloudflare walks you through it).
2. In the app: **Remote access → Your own domain**. Type the address you want (for example `pc.yourname.com`) and press **Connect with Cloudflare**.
3. Cloudflare opens in your browser once: pick your domain and click **Authorize**. The app then:
   - creates a tunnel named `beam-remote-…`
   - adds the DNS record
   - starts it

   Turn on "Start remote access when the app opens" to keep it always on.

If the address already has a DNS record, the app asks before replacing it.

**Prefer Cloudflare's dashboard?**
1. Create a tunnel there (Zero Trust → Networks → Tunnels).
2. Add a public hostname pointing to `HTTP localhost:8420`.
3. Paste the tunnel token (or the whole install command) into "Paste a tunnel token instead".

The token is kept in `secrets.json`, never in `config.json`.

## Updates

The app checks [github.com/AncientRemain/remoteweb](https://github.com/AncientRemain/remoteweb/releases) every few hours. Choose what happens in **App & updates → Updates**:
- **Install automatically** (default): downloads the new version, then installs it once nobody has been connected for a few minutes. The app closes, updates silently and starts again by itself. If remote access was on, it comes back on.
- **Download, then ask me**: the Home page and the tray show "Restart and update" when it's ready.
- **Just tell me** / **Off**.

Nothing is downloaded or installed while someone is streaming. A page that is open during an update says so and reconnects by itself, then reloads itself once into the new version (staying signed in), so open pages always run the newest page code. Pages opened before 1.7.2 need one reload by hand.

When a new version is out you hear about it, whatever the mode: a Windows notification (once per version), a banner on Home, an item in the tray menu, and a notice for anyone connected to the stream page, who can install it from Settings → About.

## Activation and selling

A new copy asks for an activation code the first time it starts. A code works once, on one PC; after that the copy keeps working, offline too. Copies set up before 1.8.0 never need a code. Activated copies check in with the activation server when they open and every 15 minutes (sending the PC's name, Windows version and app version); if it can't be reached, nothing changes.

No code? **Ask for access** sends a name and an optional message (plus the PC's name and Windows version, shown before sending). Sellers see the request and unlock it as paid or free, or decline it, and the copy activates by itself.

Seller copies have a **Seller** tab (in red) to make codes, see which ones were used and unlock access requests. Copies that existed before 1.8.0 are free for good and can sell too, once the owner allows them: nobody can prove a copy is that old, so each one waits in the owner's Seller tab (with its PC name) until the owner clicks Allow or Dismiss.

On the owner's PC (the activation server) the Seller tab also lists **every activated copy**: its PC name, Windows and app version, how it got access (which code and who sold it, an unlocked request, or an early copy), when it activated and when it last checked in. For each one the owner can give it a name, **make it a seller** or take selling away, and **remove its access** or give it back. A removed copy locks at its next check-in: anyone streaming is disconnected, remote access turns off, and it can't get back in with a new code or a request. Copies on versions before 1.10.2 show up too, but report their PC name and can be locked only after they update.

## Sound

On Windows, the app captures whatever the PC is playing with a small helper, `beam-audio.exe` (standard Windows WASAPI loopback, the same method OBS and Discord use). It works with stereo, 5.1/7.1 and "virtual surround" headsets, and folds everything to stereo. Choose "On, and mute this PC's speakers" if people at home shouldn't hear it. On a Mac, macOS records the sound itself, after asking once. The Home page and the browser's stats show whether sound is flowing and how loud it is.

Picture and sound are sent as separate streams, so the browser never delays the picture to keep lip-sync. For remote control a responsive picture matters more.

## Using it in the browser

- **Toolbar**: hover or tap the tab at the edge of the picture (the top unless you moved it), push the mouse against that edge, or press `Ctrl + Alt + Shift + M` (on touch screens a three-finger tap works too). It stays open while the mouse is near it, and the **pin** button keeps it open for good (the picture moves to make room). Each device can move it, rearrange it and add its own buttons (see "Make the stream page your own"). It has:
  - quality presets and screen switching
  - special keys (Windows key, Alt+Tab, Task Manager, arrow pad)
  - clipboard and "type this text"
  - mouse lock for games
  - sound with a volume slider, the stats overlay, full screen, settings and disconnect
  - the PC power button (circular arrow): **Stuck?** fixes, **Restart the stream**, **Restart Beam Remote**, **Sleep until…** and **Restart this PC** (see "If the PC gets stuck" and "Power and sign-in"); the red button disconnects or signs out
  - capture: screenshot, record a clip, picture-in-picture
- **Capture** (toolbar → camera button): **Screenshot** (`Ctrl + Alt + Shift + P`) saves the full-resolution picture; **Record a clip** (`Ctrl + Alt + Shift + R`) saves video with sound, up to 10 minutes, as MP4 (WebM where the browser can't make MP4); **Picture-in-picture** keeps the stream playing in a small floating window. Everything is saved to the viewing device's Downloads; the PC doesn't notice.
- **Pausing**: when the stream's tab is hidden, or nothing has been touched for a while (15 minutes by default; Settings → Display), the PC stops sending the picture and stops encoding it if nobody else is watching. Sound keeps playing; the picture is back at once.
- **Saving data**: the stream drops to the lightest preset while its window isn't in front (20 s) or nothing is touched (5 minutes), and picks the best preset by itself the first time a device connects from a new network (Settings → Stream, Picture).
- **Sound menu** (toolbar → speaker): volume up to 200%, Night mode (evens out loud and quiet sounds) and Sound only (picture off). Sound quality (High, Normal, Data saver) is in Stream quality and the stream page's settings.
- **Connection test** (toolbar → Quality → Test my connection): measures the speed of your connection to the PC and suggests the best preset, with "Use it".
- **Stats overlay** (`Ctrl + Alt + Shift + S`) shows **ping** (network round trip), **latency** (from the PC's screen to yours), fps, bitrate, packet loss, encode/decode time, the connection route and how much data this visit has used. Choose "Detailed" for graphs.
- **Phones**: touchpad mode (drag to move the cursor, tap to click, two-finger tap for right-click, two fingers to scroll, pinch to zoom) or direct mode (tap where you want to click). Tap the keyboard button to type. Add the page to your home screen for a full-screen app.
- **Ctrl + V** pastes the text from your device's clipboard into the PC (when clipboard sharing is on).
- **Picture adjustments** (Settings → Picture): brightness, contrast, saturation, hue, warmth and sharpness, with presets (Vivid, Cinema, Night, High contrast, Crisp text, Grayscale). The viewing browser does this, so it costs the PC and the stream nothing, and each device keeps its own.
- **Latency** (toolbar → Quality, or Settings → Stream), per device:
  - **Lowest latency** (default): every frame is shown the moment it arrives, like cloud-gaming services do. Best for games and quick mouse work.
  - **Balanced**: a small buffer that hides stutter on unsteady Wi-Fi.
  - **Smoothest**: a bigger buffer for slow or mobile connections.

## Make the stream page your own

Each device keeps its own setup, in the stream page's settings:

- **Look**: 10 themes (Midnight, Forest, Ember, Light and more), or your own accent, background, text, icon and cursor colours, plus toolbar opacity, corner roundness and icon thickness.
- **Toolbar**: on the top, bottom, left or right edge, or hidden (`Ctrl + Alt + Shift + M` still opens it); at either end of the edge or the middle; small, normal or large; how quickly it hides, or never. Switch off buttons you don't use, drag them into any order, and click an icon to give it another one or 1 to 3 letters. Settings always stays.
- **Custom buttons** (Toolbar → Add a button): press keys, type text, open an app on the PC, or do a Beam Remote action (stats, full screen, a profile and so on), each with its own keyboard shortcut if you like. Buttons can only open apps on the PC's own list (**Browser controls → Apps for buttons** in the app), and only for devices allowed to control the PC.
- **Profiles**: quality, controls, keybinds, look, toolbar and buttons together. A new profile starts as a copy of the one in use; switch from the toolbar or the top of Settings. Add games (their program name, like GTA5.exe) and the profile switches on by itself while one of them is in front on the PC, and back a few seconds after it leaves. **Share** copies a profile as a code a friend can paste in; codes hold settings only, never passwords or shortcuts for stuck-PC fixes.
- **On-screen controller layout** (Settings → Controls on touch screens): Move and resize, then drag each group of buttons and make it bigger or smaller; size and opacity for the whole controller.

## Game controllers

Plug a controller into the device you're watching on (USB or Bluetooth: school Chromebooks, phones, tablets, Macs and other PCs all work), open the stream page and press any button. Games on your PC see it as a real **Xbox controller**, with **vibration** sent back to the controller in your hand. Up to 4 controllers at once, for local multiplayer. Xbox, PlayStation, Switch Pro and most other controllers work; buttons are matched by position.

- **One-time setup on the PC:** **Controllers → Install controller driver**. It installs ViGEmBus, the same signed driver Sunshine and DS4Windows use; Windows asks for your approval. The viewing devices need nothing installed.
- **No controller?** On touch screens (phones, tablets, touchscreen Chromebooks) turn on the **on-screen controller** from the controller button in the toolbar: two sticks, A/B/X/Y, D-pad, bumpers, triggers, View and Menu. Tap a stick to click it. Settings → Controls → Move and resize puts each group of buttons where you want it.
- The controller button in the toolbar shows which player each controller is and turns vibration on or off.
- **Keyboard and mouse as a controller** (Settings → Controller, the controller button in the toolbar, or `Ctrl + Alt + Shift + G`): mapped keys press buttons on an Xbox controller on the PC instead of typing, and the mouse moves the right stick (click the picture to lock the mouse; Esc releases it). For games like GTA that play best with a controller. Every control can be given any key, mouse button or wheel direction; the defaults are GTA style (WASD to move, mouse to aim and shoot, Shift sprint, Space jump, F enter vehicle, Tab weapon wheel). Mouse sensitivity, a small-movement boost, invert, and whether other keys still type are in the same tab. Keybinds are kept by each device.
- Security → Rules → "Allow game controllers" turns it off for everyone; view-only mode also blocks controllers.

## Privacy screen

Choose what this PC's own monitor shows while someone is streaming, so people near the PC can't watch (**Security → Privacy screen**):

- **Normal** (default): the monitor shows what's happening, as usual.
- **Black**: looks switched off.
- **Dimmed**: a dark layer; a little of the screen shows through.
- **A message**: your own text, plus who is connected and for how long.
- **A clock**: the time and date.
- **A picture**: any image you choose.
- **Floating logo**: a slow-moving logo, like a screensaver.

The stream always shows the real screen: the cover is left out of screen capture (needs Windows 10 version 2004 or newer). Clicks and keys still reach the apps underneath. The streaming device can change it from the toolbar (the crossed-out eye) unless you turn that off. Someone at the PC can press **Ctrl + Alt + Shift + H** to see the screen again until the stream ends. **Try it for 6 seconds** shows you what it looks like.

The mouse pointer still shows on the monitor, and games in exclusive full screen can draw over the cover.

## Embedding it in your own website

1. Embedding is **on by default** (any site may show the page; signing in is still needed). To limit it, enter your sites in **Remote access → Embedding** (for example `https://mysite.com`), or leave it empty to block embedding.
2. Copy the code shown there and paste it into your page. It looks like this:
   ```html
   <iframe src="https://pc.yourname.com/" allow="fullscreen; autoplay; clipboard-read; clipboard-write; keyboard-map" allowfullscreen style="width:100%;height:600px;border:0"></iframe>
   ```
3. **Test on this PC** opens a page that frames the stream exactly like another website would.

Use an `https://` address (your own domain or a quick link): https websites can't show `http://` pages. Inside a frame the page signs in with its own token, so it works even where the browser blocks cookies in frames (Safari, school and work Chromebooks, sandboxed frames).

## How it streams

| | WebRTC | WebSocket |
|---|---|---|
| Path | Direct peer-to-peer (UDP) | Through the web page's own connection |
| Latency | Lowest | A little higher |
| Works through tunnels | Usually: it connects directly even when you opened a tunnel link | Always |
| Needs | Any modern browser | An https link (tunnel/HTTPS) or this PC |

**Auto** (the default) tries WebRTC first and switches to WebSocket if no direct path is found. On networks that block direct connections (many schools and workplaces) the page notices within about 2.5 seconds and remembers it for that network for 12 hours, so the next connection starts on the web stream straight away.

Video is encoded on the graphics card. The codec is **Automatic** by default: **HEVC (H.265)** when the viewing device can decode it in hardware (Chrome and Edge on most PCs and Chromebooks, Safari), which gives the same picture with noticeably less data, and **H.264** everywhere else. Over WebRTC the graphics card handles full resolution. In WebSocket mode the browser's encoder only uses the graphics card up to 1080p, so a bigger screen is sent at 1080p instead of being encoded on the processor. In WebSocket mode a keyframe is sent only when the stream needs one (plus every 30 seconds at most), which avoids bursts of data through tunnels.

Chromium's screen capture tops out at about 50–60 frames per second on most PCs, so settings above 60 fps rarely help.

**Connections that hold up**
- If the page's connection drops (Wi-Fi hiccup, phone switching networks, tunnel blip), it reconnects within a second and picks up the same session. A WebRTC picture keeps playing meanwhile; a WebSocket stream continues at the next keyframe.
- Dead connections are noticed in seconds (heartbeats both ways), not minutes.
- **A frozen picture fixes itself.** If the PC is sending but the picture stops changing, the page first asks for a fresh keyframe with a new decoder (about 2.5 s), then restarts the stream by itself as switching modes would (about 6 s), and if it keeps happening, the PC captures its screen afresh too. Each restart is noted in the activity log. A still screen never counts as frozen.
- In WebSocket mode, a slow connection never leaves the picture waiting: the PC pauses until the backlog has cleared, then sends a fresh keyframe, and keeps asking until one gets through. Bitrate changes (the stream adapting to the connection) no longer cost a keyframe.
- If the PC's screen has gone to sleep, the app wakes it before streaming, and says so clearly if the monitor is switched off.
- Phones on the same Wi-Fi connect directly: the PC offers its real network address to WebRTC.
- **App & updates → Diagnostics** checks that Windows Firewall lets devices on your network in, with a one-click fix.

**Built for speed**
- **Stream priority.** While someone is connected, the streaming processes get more CPU time, are never put in Windows' Efficiency mode or timer throttling, and get priority on the graphics card (App & updates → Stream priority), so a heavy game can't make the stream stutter.
- **No throttling.** The hidden capture window is never slowed down as a "background" page.
- **Faster mouse.** Mouse movement is sent as soon as it happens (raw pointer updates on https pages), not once per screen refresh.
- **Small sound buffer.** Sound is buffered as little as possible (12–45 ms in Lowest latency mode).

Measured on an RTX 5070 PC (1080p60, local network, browser on the same PC):
- **Latency:** about 17 ms over WebRTC in Lowest latency mode (55 ms in Balanced), screen to screen.
- **Under load:** 52 fps with every CPU core busy.
- **App CPU use:** about 2%.

## Change anything without code

- **Search** (Ctrl + K in the app) finds any setting, button or help topic and takes you straight to it. The stream page's settings have their own search box too.

- Every setting is on the app's pages and lives in **`config.json`** (App & updates → Edit config.json). Edit it by hand if you like: the app reloads it as soon as you save. If there's a mistake, the app keeps running on its current settings and tells you what's wrong.
- **Quality presets** (names, resolution, fps, bitrate) can be edited on the Stream quality page or in `config.json`.
- **Look**: app name, sign-in message, colours, theme, background, corner roundness and font are on the Appearance page.
- **`custom.css`** (Appearance → Edit custom.css) restyles anything on the browser page and in the app.
- **Export / Import settings** to copy your setup to another PC. The settings file never contains your password; that lives separately in `secrets.json`.

Settings folder: `%APPDATA%\Beam Remote\` (on a Mac: `~/Library/Application Support/Beam Remote/`).

## Streaming on and off

The app's **Home** page is mainly one switch: **Turn off streaming** / **Turn on streaming** (also in the tray menu). Off disconnects everyone and nobody can sign in; pages that were connected wait and connect again by themselves when it's turned back on. Remote access stops too, except on the PC that runs the activation server.

## If the PC gets stuck

Some windows, like a Windows passkey or security prompt, don't accept simulated clicks and keys, so the mouse seems frozen. The PC power button's **Stuck?** section has fixes that run inside Beam Remote on the PC instead, so they still work then:

- **Unfreeze** (`Ctrl + Alt + Shift + U`): lets go of every key and mouse button, wakes the screen and restarts the picture.
- **Force-close the app in front** (`Ctrl + Alt + Shift + K`): closes the frozen app or prompt (unsaved work in it is lost).
- **Show the desktop** (`Ctrl + Alt + Shift + D`): minimizes every window.
- **Close all apps**, **Restart the stream** and **Restart Beam Remote**: no keys until you set them.

Each device sets its own keys in the stream page's **Settings → Controls → If the PC gets stuck** (they need Ctrl or Alt, so normal typing still reaches the PC). Beam Remote itself and Windows' own programs are never closed. Windows' most protected windows can only be closed once Beam Remote runs as administrator (App & updates → Restart as administrator, done once at the PC).

## Power and sign-in

From the stream page's PC power button:

- **Restart this PC**: the PC restarts, Beam Remote opens again on its own (once, even if it doesn't normally start with Windows), turns remote access back on, and the page reconnects by itself.
- **Sleep until…**: pick a time or 1, 2, 4 or 8 hours. The PC sleeps, or hibernates (no power at all), and wakes itself at that time through a Windows wake-up task. Beam Remote keeps the screen on for 10 minutes after waking so you can connect. A PC that's completely shut down can't be woken by Windows, so there's no timed shutdown.

Both only get you back in if Windows doesn't stop at a sign-in screen. The app's **Power & sign-in** page shows and changes what's needed: signing in by itself after a restart (opens Windows' own window, so the password is only typed into Windows), not asking for sign-in after waking, and wake timers. Changes go through Windows' admin prompt. "Let connected devices restart or sleep this PC" turns the power menu off.

## Security

- The password is stored as a scrypt hash. Signed-in devices get random session tokens (only their hashes are stored).
- Wrong passwords lock out that address after 5 tries for 15 minutes (adjustable).
- Optional two-step sign-in works with any authenticator app.
- Optional allowed-address list (whole addresses, prefixes like `192.168.1.` or ranges like `192.168.1.0/24`), view-only mode, and a Windows notification on every new sign-in.
- Behind a tunnel, the visitor's real address is used for lockouts and the allowed list; a visitor can't fake it by sending forwarding headers.
- Other websites can't use your signed-in browser to reach the PC: same-site cookies plus an origin check. Embedded pages sign in with their own token instead, and only the sites you list may frame the page.
- A security log records sign-ins, failures, lockouts and connections.

## Limits (Windows rules, same for every remote-desktop app)

- The **lock screen** and **UAC prompts** can't be captured or clicked. Don't lock the PC (Win+L) while away; turn on "Keep this PC awake".
- **Ctrl+Alt+Del** can't be sent; use the Task Manager key instead.
- To control **programs running as administrator**, use App & updates → Restart as administrator.
- If no speakers or headphones are set as the default playback device, there's no sound to capture.

## For developers

```
npm install
npm start               # run from source
npm test                # unit tests
npm run icons           # redraw assets/icon.png / icon.ico
npm run build:audio     # rebuild assets/beam-audio.exe (uses the C# compiler built into Windows)
npm run build:pad       # rebuild assets/beam-pad.exe (virtual controllers, same compiler)
npm run dist            # build the Windows installer into dist/ (npm run build:setup builds only its window)
npm run dist:mac        # build the Mac app into dist/ (only works on a Mac)
npm run release         # build and publish a GitHub release (needs GH_TOKEN or Git signed in to GitHub)
```

A Mac app can only be built on a Mac. The **Mac app** workflow (GitHub → Actions → Mac app → Run workflow) does that on GitHub's Macs and tries the app there (`scripts/mac-check.js`). Download `beam-remote-mac` from the finished run, unpack it, and publish both versions together with `npm run release -- --mac=<that folder>`.

Developer switches (environment variables):
- `BEAM_DEBUG=1` writes step markers to `debug.log`.
- `BEAM_INPUT_DRYRUN=1` logs input instead of sending it to Windows; `BEAM_PAD_DRYRUN=1` does the same for controllers.
- `BEAM_SHOT_DIR=<folder>` saves screenshots of every dashboard page.
- `BEAM_DEV_SCRIPT=<file>` runs a script in the dashboard after it opens.
- `BEAM_UPDATE_URL=<url>` checks a local folder for updates instead of GitHub (with `latest.yml` in it); `BEAM_UPDATE_DRYRUN=1` stops before installing.

`--data-dir=<folder>` runs with a separate settings folder.

Layout:
- `src/main`: Electron main. Settings, sign-in, web server, tunnels and your own domain (`cloudflare.js`), input, and sound (`audio.js`).
- `src/capture`: the hidden window that captures and encodes.
- `src/web`: the browser page.
- `src/app`: the dashboard.
- `installer`: the Windows installer's own window (`Setup.cs`, `window.xaml`) and the picture in the Mac installer's window.
- `tools/beam-audio`: the sound helper's source.
- `tools/beam-pad`: the virtual-controller helper's source (talks to the ViGEmBus driver).
