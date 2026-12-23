// Settings: defaults, a schema that both checks the file and draws the Settings screens,
// and load/save of config.json in the user's data folder. Anything in config.json can be
// edited by hand; bad or missing values fall back to the defaults below.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MAC } = require('./platform');

const RESOLUTIONS = ['native', '2160p', '1440p', '1080p', '900p', '720p', '540p', '480p', '360p'];
const FPS = [10, 15, 24, 30, 45, 60, 75, 90, 120, 144, 165, 240];

const DEFAULTS = {
  version: 3,
  server: {
    port: 8420,
    bindAddress: '0.0.0.0',
    https: false,
    httpsPort: 8421,
  },
  security: {
    sessionDays: 30,
    maxFailedAttempts: 5,
    lockoutMinutes: 15,
    maxClients: 1,
    newClientPolicy: 'replace',
    allowControl: true,
    allowRestart: true,
    blockWinKey: false,
    notifyOnSignIn: true,
    allowedIps: '',
    embedOrigins: '*',
    allowControllers: true,
  },
  stream: {
    display: 'primary',
    resolution: '1080p',
    fps: 60,
    bitrateKbps: 20000,
    codec: 'auto',
    audio: 'loopback',
    audioQuality: 'high',
    contentHint: 'motion',
    degradation: 'balanced',
    transport: 'auto',
    keyframeSeconds: 30,
    hardwareEncoding: 'prefer-hardware',
  },
  // Apps the stream page's custom buttons may open on this PC (Browser controls, Apps for buttons).
  launchApps: [],
  presets: [
    { name: 'Ultra', resolution: 'native', fps: 60, bitrateKbps: 40000 },
    { name: 'High', resolution: '1080p', fps: 60, bitrateKbps: 20000 },
    { name: 'Gaming', resolution: '1080p', fps: 120, bitrateKbps: 35000 },
    { name: 'Balanced', resolution: '1080p', fps: 30, bitrateKbps: 8000 },
    { name: 'Data saver', resolution: '720p', fps: 30, bitrateKbps: 3000 },
    { name: 'Mobile data', resolution: '540p', fps: 24, bitrateKbps: 1200 },
  ],
  network: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
    tunnel: 'cloudflare',
    tunnelAutoStart: false,
    tunnelCommand: '',
    publicUrl: '',
    domain: '',
  },
  client: {
    stats: 'compact',
    statsPosition: 'top-left',
    mouseMode: 'absolute',
    touchMode: 'touchpad',
    localCursor: 'dot',
    scrollSpeed: 1,
    invertScroll: false,
    scaleMode: 'fit',
    smoothing: true,
    latency: 'lowest',
    clipboardSync: true,
    toolbar: 'top',
    sound: true,
    volume: 100,
    nightMode: false,
    lowAway: true,
    lowIdle: 5,
    autoQuality: true,
    pauseHidden: true,
    pauseIdle: 15,
    controllerVibration: true,
    touchController: false,
    // Keyboard and mouse as a controller (the keybinds themselves are kept by each device).
    keyController: false,
    keyControllerMouse: true,
    keyControllerSens: 6,
    keyControllerBoost: 20,
    keyControllerInvert: false,
    keyControllerPass: true,
    // Picture adjustments, done by the viewing browser (no cost to this PC or the stream).
    picBrightness: 100,
    picContrast: 100,
    picSaturation: 100,
    picHue: 0,
    picWarmth: 0,
    picSharpen: 0,
  },
  appearance: {
    appName: 'Beam Remote',
    welcomeText: 'Sign in to connect to this PC.',
    accent: '#3a7afe',
    accent2: '#e5a50a',
    theme: 'dark',
    background: 'solid',
    wallpaper: '',
    wallpaperDim: 30,
    wallpaperBlur: 0,
    wallpaperFit: 'cover',
    wallpaperPos: 'center',
    bgColor: '#0e0f11',
    loginPos: 'center',
    loginWidth: 360,
    cardOpacity: 100,
    cardBlur: 0,
    cardBorder: true,
    cardShadow: true,
    cardOwnColor: false,
    cardColor: '#151619',
    loginText: 'auto',
    logo: 'app',
    logoFile: '',
    logoSize: 36,
    showName: true,
    titleSize: 18,
    buttonText: 'Connect',
    footerText: '',
    radius: 8,
    font: '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", sans-serif',
  },
  app: {
    streaming: true,
    startWithWindows: false,
    startMinimized: false,
    closeToTray: true,
    keepAwake: true,
    streamPriority: 'high',
    updates: 'auto',
  },
  // What this PC's own monitor shows while someone streams (the stream always shows the real screen).
  privacy: {
    screen: 'normal',
    message: 'This PC is being used remotely.',
    showDevice: true,
    picture: '',
    screens: 'all',
    browserCanChange: true,
  },
};

const enumOf = (values, labels) => ({ type: 'enum', values, labels });

// Every setting: type, limits, and the words the Settings screens show for it.
const SCHEMA = {
  'server.port': { type: 'int', min: 1024, max: 65535, label: 'Port', help: 'The port the stream page is served on. Tunnels and port forwarding point here.', restart: true },
  'server.bindAddress': { ...enumOf(['0.0.0.0', '127.0.0.1'], ['This PC + home network', 'This PC only (tunnel)']), label: 'Who can reach the page directly', help: '"This PC only" hides it from your home network; only a tunnel on this PC can reach it.', restart: true },
  'server.https': { type: 'bool', label: 'Also serve HTTPS', help: 'Adds an encrypted https:// address (self-signed certificate) for home network or port-forward use. Your browser will warn once; that is expected.', restart: true },
  'server.httpsPort': { type: 'int', min: 1024, max: 65535, label: 'HTTPS port', restart: true },

  'security.sessionDays': { type: 'int', min: 1, max: 365, label: 'Stay signed in for (days)', help: 'Only when "Remember this device" is ticked at sign-in. Otherwise the sign-in ends when the browser closes.' },
  'security.maxFailedAttempts': { type: 'int', min: 3, max: 50, label: 'Wrong passwords before lockout' },
  'security.lockoutMinutes': { type: 'int', min: 1, max: 1440, label: 'Lockout length (minutes)' },
  'security.maxClients': { type: 'int', min: 1, max: 4, label: 'Devices streaming at once' },
  'security.newClientPolicy': { ...enumOf(['replace', 'reject'], ['New device takes over', 'Keep the current device']), label: 'When another device connects' },
  'security.allowControl': { type: 'bool', label: 'Allow mouse and keyboard control', help: 'Turn off for view-only streaming.' },
  'security.allowRestart': { type: 'bool', label: 'Let connected devices restart or sleep this PC', help: 'Adds "Restart this PC" and "Sleep until…" to the stream page\'s power menu. Beam Remote comes back by itself afterwards, so you can reconnect.' },
  'security.blockWinKey': { type: 'bool', label: 'Block the Windows key', help: 'Stops the remote device from pressing the Windows key.' },
  'security.notifyOnSignIn': { type: 'bool', label: 'Notify me on this PC when someone signs in' },
  'security.allowedIps': { type: 'text', label: 'Only allow these IP addresses (optional)', help: 'Comma-separated. A whole address allows only that address; "192.168.1." allows every address starting that way; ranges like "192.168.1.0/24" work too. Leave empty to allow any address that knows the password.', placeholder: 'any' },

  'security.allowControllers': { type: 'bool', label: 'Allow game controllers', help: 'Controllers held at the viewing device (also Chromebooks, phones and tablets) work on this PC as Xbox controllers. This PC needs the controller driver once (Controllers page).' },
  'security.embedOrigins': { type: 'text', max: 1000, label: 'Websites allowed to embed this page', help: '* (the default) lets any website show this page in a frame; signing in is still needed. Or list sites, e.g. "https://mysite.com, https://dash.example.org". Leave empty to block embedding. Websites can only frame https addresses (a quick link or your own domain).', placeholder: 'none' },
  'stream.display': { type: 'display', label: 'Screen to stream', help: 'You can also switch screens from the browser toolbar.' },
  'stream.resolution': { ...enumOf(RESOLUTIONS, ['Native (full)', '4K (2160p)', '1440p', '1080p', '900p', '720p', '540p', '480p', '360p']), label: 'Resolution', help: 'Biggest picture sent. Lower = less data and lower latency on slow connections. Many graphics cards only hardware-encode up to 1080p; above that the processor does the work.' },
  'stream.fps': { type: 'enumInt', values: FPS, label: 'Frames per second', help: 'Above 60 needs a fast connection and a high-refresh monitor on this PC.' },
  'stream.bitrateKbps': { type: 'int', min: 300, max: 150000, step: 100, label: 'Max bitrate (kbps)', help: '1000 kbps = 1 Mbps. 8-20 Mbps looks great at 1080p; use 1-3 Mbps on mobile data.' },
  'stream.codec': { ...enumOf(['auto', 'H264', 'H265', 'VP9', 'AV1', 'VP8'], ['Automatic (HEVC when the device can play it, else H.264)', 'H.264 (works everywhere)', 'HEVC / H.265 (same picture with less data)', 'VP9 (sharper text, processor)', 'AV1 (processor, slow)', 'VP8 (most compatible)']), label: 'Video codec', help: 'Automatic picks HEVC when the viewing device can decode it in hardware (Chrome and Edge on most PCs and Chromebooks, Safari), which needs less data for the same picture, and H.264 everywhere else.' },
  'stream.audioQuality': { ...enumOf(['high', 'normal', 'saver'], ['High (160 kbps)', 'Normal (96 kbps)', 'Data saver (48 kbps)']), label: 'Sound quality', help: 'Stereo either way. Data saver uses about a third of the data, for slow or mobile connections.' },
  'stream.audio': { ...enumOf(['loopback', 'loopbackWithMute', 'off'], ['On', 'On, and mute this PC\'s speakers', 'Off']), label: 'Sound' },
  'stream.contentHint': { ...enumOf(['motion', 'detail', 'text'], ['Smooth motion (games, video)', 'Sharp detail', 'Text (documents, code)']), label: 'Optimise for' },
  'stream.degradation': { ...enumOf(['balanced', 'maintain-framerate', 'maintain-resolution'], ['Balanced', 'Keep frame rate', 'Keep resolution']), label: 'When the connection is slow' },
  'stream.transport': { ...enumOf(['auto', 'webrtc', 'websocket'], ['Auto (best available)', 'WebRTC only (peer-to-peer)', 'WebSocket only (through tunnels)']), label: 'Connection type', help: 'Auto tries a direct peer-to-peer connection first and falls back to streaming through the tunnel.' },
  'stream.keyframeSeconds': { type: 'int', min: 1, max: 60, label: 'Keyframe at least every (seconds)', help: 'WebSocket mode only. A keyframe is also sent whenever the stream needs one, so a long interval saves data and avoids stutter through tunnels.' },
  'stream.hardwareEncoding': { ...enumOf(['prefer-hardware', 'no-preference', 'prefer-software'], ['Prefer graphics card', 'Automatic', 'Prefer processor']), label: 'Encoder', help: 'WebSocket mode only. WebRTC always picks automatically.' },

  'network.tunnel': { ...enumOf(['cloudflare', 'cloudflare-domain', 'custom', 'none'], ['Cloudflare quick tunnel (free, no account)', 'My own domain (Cloudflare)', 'My own command (ngrok...)', 'None (Tailscale / port forwarding)']), label: 'Remote access method' },
  'network.domain': { type: 'text', max: 253, label: 'Your address', help: 'The web address for your PC, on a domain you have added to Cloudflare, e.g. pc.yourname.com.', placeholder: 'pc.yourdomain.com' },
  'network.tunnelAutoStart': { type: 'bool', label: 'Start remote access when the app opens' },
  'network.tunnelCommand': { type: 'text', label: 'Custom tunnel command', help: 'Runs when you press Start. Use {port} for the port. The first https:// address it prints is shown as your link.', placeholder: 'ngrok http {port}' },
  'network.publicUrl': { type: 'text', label: 'My fixed public address (optional)', help: 'If you have your own domain, port forwarding or Tailscale name, put the address here so it is shown with a QR code.', placeholder: 'https://pc.example.com' },
  'network.iceServers': { type: 'json', label: 'STUN / TURN servers (JSON)', help: 'Used to find a direct path between your device and this PC. Add a TURN server here if peer-to-peer never connects.' },

  'client.stats': { ...enumOf(['compact', 'full', 'off'], ['Compact', 'Detailed with graphs', 'Hidden']), label: 'Stats overlay' },
  'client.statsPosition': { ...enumOf(['top-left', 'top-right', 'bottom-left', 'bottom-right'], ['Top left', 'Top right', 'Bottom left', 'Bottom right']), label: 'Stats position' },
  'client.mouseMode': { ...enumOf(['absolute', 'relative'], ['Normal (desktop)', 'Locked (games)']), label: 'Mouse mode', help: 'Locked captures your mouse for 3D games. Press Esc to release it.' },
  'client.touchMode': { ...enumOf(['touchpad', 'direct'], ['Touchpad (drag to move the cursor)', 'Direct (tap where you want to click)']), label: 'Touch screens' },
  'client.localCursor': { ...enumOf(['dot', 'arrow', 'hidden'], ['Small dot', 'Normal arrow', 'Hidden']), label: 'Your own cursor over the stream' },
  'client.scrollSpeed': { type: 'num', min: 0.1, max: 5, step: 0.1, label: 'Scroll speed' },
  'client.invertScroll': { type: 'bool', label: 'Invert scrolling' },
  'client.scaleMode': { ...enumOf(['fit', 'fill', 'native'], ['Fit to window', 'Fill window (crop)', 'Actual pixels']), label: 'Picture size' },
  'client.smoothing': { type: 'bool', label: 'Smooth scaling' },
  'client.latency': { ...enumOf(['lowest', 'balanced', 'smooth'], ['Lowest latency', 'Balanced', 'Smoothest']), label: 'Latency mode', help: 'Lowest latency shows each frame the moment it arrives and keeps sound buffers tiny: best for games and quick mouse work. Balanced and Smoothest add a small buffer that hides stutter on unsteady connections (school or mobile networks).' },
  'client.clipboardSync': { type: 'bool', label: 'Share clipboard text' },
  'client.toolbar': { ...enumOf(['top', 'bottom', 'left', 'right', 'hidden'], ['Top', 'Bottom', 'Left', 'Right', 'Hidden (hotkey only)']), label: 'Toolbar position', help: 'Ctrl + Alt + Shift + M always opens the menu.' },
  'client.sound': { type: 'bool', label: 'Play sound' },
  'client.pauseHidden': { type: 'bool', label: 'Pause the picture when the tab is hidden', help: 'Saves data and battery while you look at something else. Sound keeps playing, and the picture is back the moment you return.' },
  'client.pauseIdle': { type: 'enumInt', values: [0, 5, 10, 15, 30, 60], labels: ['Never', 'After 5 minutes', 'After 10 minutes', 'After 15 minutes', 'After 30 minutes', 'After 1 hour'], label: 'Pause the picture when not in use', help: 'With no mouse, keyboard, touch or controller input for that long. Any input brings it back at once.' },
  'client.volume': { type: 'int', min: 0, max: 200, step: 5, label: 'Volume (%)', help: 'How loud this device plays the sound from the PC; above 100% boosts quiet sound. Recordings keep the normal level.' },
  'client.nightMode': { type: 'bool', label: 'Night mode for sound', help: 'Evens out loud and quiet sounds, so explosions don\'t blast and voices stay clear at low volume.' },
  'client.lowAway': { type: 'bool', label: 'Lowest quality while this window isn\'t in front', help: 'When you switch to another window for 20 seconds, the stream drops to the lightest preset to save data. It goes back the moment you return.' },
  'client.lowIdle': { type: 'enumInt', values: [0, 2, 5, 10], labels: ['Never', 'After 2 minutes', 'After 5 minutes', 'After 10 minutes'], label: 'Lowest quality when not in use', help: 'With no mouse, keyboard, touch or controller input for that long. Any input brings the quality back at once.' },
  'client.autoQuality': { type: 'bool', label: 'Pick the quality for each new network', help: 'The first time this device connects from a network, a quick connection test chooses the best preset, and it is remembered for that network. Choosing a quality yourself turns this off for this device.' },
  'client.controllerVibration': { type: 'bool', label: 'Controller vibration', help: "Lets games rumble the controller you're holding (Chrome and Edge, including Chromebooks)." },
  'client.touchController': { type: 'bool', label: 'On-screen controller', help: 'Shows controller buttons and sticks on touch screens, for games when no controller is connected.' },
  'client.keyController': { type: 'bool', label: 'Keyboard and mouse as a controller', help: 'Mapped keys press buttons on a controller on the PC instead of typing, for games like GTA that play best with one. Ctrl + Alt + Shift + G turns it on or off.' },
  'client.keyControllerMouse': { type: 'bool', label: 'Mouse moves the right stick', help: 'Click the picture to lock the mouse to it. Esc releases it.' },
  'client.keyControllerSens': { type: 'int', min: 1, max: 20, step: 1, label: 'Mouse sensitivity' },
  'client.keyControllerBoost': { type: 'int', min: 0, max: 40, step: 1, label: 'Small movement boost', help: "Raise it if slow mouse movements don't turn the camera. Lower it if aiming feels jumpy." },
  'client.keyControllerInvert': { type: 'bool', label: 'Invert mouse up and down' },
  'client.keyControllerPass': { type: 'bool', label: 'Other keys still type on the PC', help: 'Off: only mapped keys do anything while the keyboard is a controller.' },
  'client.picBrightness': { type: 'int', min: 50, max: 150, step: 1, label: 'Brightness (%)' },
  'client.picContrast': { type: 'int', min: 50, max: 150, step: 1, label: 'Contrast (%)' },
  'client.picSaturation': { type: 'int', min: 0, max: 200, step: 1, label: 'Saturation (%)' },
  'client.picHue': { type: 'int', min: -180, max: 180, step: 1, label: 'Hue shift (degrees)' },
  'client.picWarmth': { type: 'int', min: 0, max: 100, step: 1, label: 'Warmth (%)', help: 'A warm tint, easier on the eyes at night.' },
  'client.picSharpen': { type: 'int', min: 0, max: 100, step: 1, label: 'Sharpness (%)', help: 'Crisper edges and text, especially at lower quality settings.' },

  'appearance.appName': { type: 'text', max: 40, label: 'App name', help: 'Shown on the sign-in page and this window.' },
  'appearance.welcomeText': { type: 'text', max: 120, label: 'Sign-in page message' },
  'appearance.accent': { type: 'color', label: 'Accent colour', help: 'Buttons, switches, selections and the ping graph.' },
  'appearance.accent2': { type: 'color', label: 'Graph colour', help: 'The latency line in the stats graphs.' },
  'appearance.theme': { ...enumOf(['dark', 'light', 'system'], ['Dark', 'Light', 'Match the device']), label: 'Theme' },
  'appearance.background': { ...enumOf(['solid', 'color', 'grid', 'aurora', 'image'], ['Plain (theme colour)', 'One colour', 'Dot grid', 'Soft glow', 'Wallpaper (your picture)']), label: 'Sign-in page background' },
  'appearance.wallpaper': { type: 'text', max: 80, label: 'Wallpaper' },
  'appearance.wallpaperDim': { type: 'int', min: 0, max: 90, step: 5, slider: true, unit: '%', label: 'Darken', help: 'Keeps the sign-in box easy to read on bright pictures.' },
  'appearance.wallpaperBlur': { type: 'int', min: 0, max: 30, step: 1, slider: true, unit: 'px', label: 'Blur' },
  'appearance.wallpaperFit': { ...enumOf(['cover', 'contain', 'center', 'tile'], ['Fill the screen', 'Fit the whole picture', 'Actual size, centred', 'Tile']), label: 'Fit' },
  'appearance.wallpaperPos': { ...enumOf(['center', 'top', 'bottom', 'left', 'right'], ['Centre', 'Top', 'Bottom', 'Left', 'Right']), label: 'Keep in view', help: 'Which part of the picture stays visible when the screen is a different shape.' },
  'appearance.bgColor': { type: 'color', label: 'Background colour' },
  'appearance.loginPos': { ...enumOf(['center', 'left', 'right'], ['Centre', 'Left', 'Right']), label: 'Position', help: 'Phones always show it in the centre.' },
  'appearance.loginWidth': { type: 'int', min: 280, max: 560, step: 10, slider: true, unit: 'px', label: 'Width' },
  'appearance.cardOpacity': { type: 'int', min: 0, max: 100, step: 5, slider: true, unit: '%', label: 'Box opacity', help: '0% leaves only the fields and button on the background.' },
  'appearance.cardBlur': { type: 'int', min: 0, max: 40, step: 1, slider: true, unit: 'px', label: 'Blur behind the box', help: 'Softens the background under a see-through box.' },
  'appearance.cardBorder': { type: 'bool', label: 'Border' },
  'appearance.cardShadow': { type: 'bool', label: 'Shadow' },
  'appearance.cardOwnColor': { type: 'bool', label: 'Own box colour', help: 'Off: the theme\'s colour.' },
  'appearance.cardColor': { type: 'color', label: 'Box colour' },
  'appearance.loginText': { ...enumOf(['auto', 'light', 'dark'], ['Theme', 'Light', 'Dark']), label: 'Text colour', help: 'Light text suits dark pictures and see-through boxes, dark text suits bright ones.' },
  'appearance.logo': { ...enumOf(['app', 'custom', 'none'], ['Beam Remote icon', 'My own logo', 'No logo']), label: 'Logo' },
  'appearance.logoFile': { type: 'text', max: 80, label: 'Logo file' },
  'appearance.logoSize': { type: 'int', min: 20, max: 120, step: 2, slider: true, unit: 'px', label: 'Logo size' },
  'appearance.showName': { type: 'bool', label: 'Show the app name' },
  'appearance.titleSize': { type: 'int', min: 14, max: 44, step: 1, slider: true, unit: 'px', label: 'Name size' },
  'appearance.buttonText': { type: 'text', max: 24, label: 'Button text', placeholder: 'Connect' },
  'appearance.footerText': { type: 'text', max: 200, label: 'Text under the box', help: 'For example who the PC belongs to, or who to ask for access. Leave empty for none.' },
  'appearance.radius': { type: 'int', min: 0, max: 16, label: 'Corner radius (px)' },
  'appearance.font': { type: 'text', max: 200, label: 'Font' },

  'app.startWithWindows': { type: 'bool', label: 'Start when I sign in to Windows' },
  'app.startMinimized': { type: 'bool', label: 'Start hidden in the tray' },
  'app.closeToTray': { type: 'bool', label: 'Closing the window keeps it running in the tray' },
  'app.keepAwake': { type: 'bool', label: 'Keep this PC awake while a device is connected' },
  'app.streaming': { type: 'bool', label: 'Streaming', help: 'Off: nobody can connect, and anyone streaming is disconnected.' },
  'app.streamPriority': { ...enumOf(['high', 'normal'], ['High (smooth even while gaming)', 'Normal']), label: 'Stream priority', help: 'High runs the stream above other programs while a device is connected: more CPU time, no Windows power throttling, and priority on the graphics card, so a heavy game can\'t make it stutter.' },
  'privacy.screen': { ...enumOf(['normal', 'black', 'dim', 'message', 'clock', 'picture', 'logo'], ['Normal (show the screen)', 'Black (looks switched off)', 'Dimmed', 'A message', 'A clock', 'A picture', 'Floating logo']), label: "This PC's monitor while streaming", help: "Covers the monitor here so people near the PC can't watch. The stream itself always shows the real screen." },
  'privacy.message': { type: 'text', max: 200, label: 'Message', help: 'Shown with "A message".', placeholder: 'This PC is being used remotely.' },
  'privacy.showDevice': { type: 'bool', label: 'Say who is connected', help: 'Shows the connected device and for how long on the message and clock screens.' },
  'privacy.picture': { type: 'text', max: 500, label: 'Picture', help: 'Shown with "A picture".' },
  'privacy.screens': { ...enumOf(['all', 'streamed'], ['All monitors', 'Only the monitor being streamed']), label: 'Monitors to cover' },
  'privacy.browserCanChange': { type: 'bool', label: 'Let the streaming device change it', help: "Adds a \"This PC's monitor\" menu to the stream page's toolbar." },
  'app.updates': { ...enumOf(['auto', 'download', 'notify', 'off'], ['Install automatically', 'Download, then ask me', 'Just tell me', 'Off']), label: 'When a new version is out', help: 'Automatic updates install only after nobody has been connected for a few minutes. The app then starts again by itself, with remote access back on if it was on.' },
};

// What a Mac calls differently or can't do (the word "PC" itself is changed by src/web/mac.js).
if (MAC) {
  const differs = {
    'app.startWithWindows': { label: 'Start when I log in' },
    'app.updates': { ...enumOf(['auto', 'off'], ['Tell me', 'Off']), help: 'On a Mac, you download the new version and replace the old app with it yourself.' },
    'security.blockWinKey': { label: 'Block the Command key', help: 'Stops the remote device from pressing ⌘ Command.' },
    'stream.audio': { ...enumOf(['loopback', 'off'], ['On', 'Off']), help: 'macOS asks once whether Beam Remote may record this Mac\'s sound.' },
  };
  for (const [key, change] of Object.entries(differs)) Object.assign(SCHEMA[key], change);
}

const get = (obj, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
function set(obj, p, value) {
  const keys = p.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; }
  o[keys[keys.length - 1]] = value;
}
const clone = v => JSON.parse(JSON.stringify(v));

// Returns a cleaned value for one setting, or undefined when it is unusable.
function check(rule, v) {
  switch (rule.type) {
    case 'bool': return typeof v === 'boolean' ? v : (v === 'true' ? true : v === 'false' ? false : undefined);
    case 'int': case 'num': {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
      const r = rule.type === 'int' ? Math.round(n) : n;
      return Math.max(rule.min ?? -Infinity, Math.min(rule.max ?? Infinity, r));
    }
    case 'enum': return rule.values.includes(v) ? v : undefined;
    case 'enumInt': { const n = Number(v); return rule.values.includes(n) ? n : undefined; }
    case 'text': return typeof v === 'string' ? v.slice(0, rule.max || 2000) : undefined;
    case 'color': return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined;
    case 'display': return typeof v === 'string' && v.length < 64 ? v : (typeof v === 'number' ? String(v) : undefined);
    case 'json': return v;
    default: return undefined;
  }
}

function cleanIce(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const s of list.slice(0, 10)) {
    if (!s || (typeof s.urls !== 'string' && !Array.isArray(s.urls))) continue;
    const urls = [].concat(s.urls).filter(u => typeof u === 'string' && /^(stun|stuns|turn|turns):/i.test(u));
    if (!urls.length) continue;
    const e = { urls: urls.length === 1 ? urls[0] : urls };
    if (typeof s.username === 'string') e.username = s.username;
    if (typeof s.credential === 'string') e.credential = s.credential;
    out.push(e);
  }
  return out;
}

// Only files the owner picked; each keeps a stable id the stream page refers to.
function cleanLaunchApps(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  const seen = new Set();
  for (const a of list.slice(0, 24)) {
    if (!a || typeof a.path !== 'string' || !a.path.trim() || a.path.length > 400) continue;
    let id = typeof a.id === 'string' && /^[a-z0-9]{4,24}$/.test(a.id) ? a.id : crypto.randomBytes(5).toString('hex');
    if (seen.has(id)) id = crypto.randomBytes(5).toString('hex');
    seen.add(id);
    const file = a.path.trim();
    const given = typeof a.name === 'string' ? a.name.trim() : '';
    const name = (given || file.split(/[\\/]/).pop().replace(/\.(exe|lnk|url|bat|cmd|app)$/i, '').trim()).slice(0, 40) || 'App';
    out.push({ id, name, path: file });
  }
  return out;
}

function cleanPresets(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const p of list.slice(0, 12)) {
    if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
    const res = check(SCHEMA['stream.resolution'], p.resolution);
    const fps = check(SCHEMA['stream.fps'], p.fps);
    const kbps = check(SCHEMA['stream.bitrateKbps'], p.bitrateKbps);
    if (res === undefined || fps === undefined || kbps === undefined) continue;
    out.push({ name: p.name.trim().slice(0, 24), resolution: res, fps, bitrateKbps: kbps });
  }
  return out;
}

// Builds a full, valid config from whatever was in the file. Problems are listed, not thrown.
// Files from older versions: settings still at an old default move to the new default.
const CONFIG_VERSION = 3;
function migrate(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const v = Number(raw.version) || 1;
  if (v >= CONFIG_VERSION) return false;
  if (v < 2 && raw.stream && typeof raw.stream === 'object') {
    if (raw.stream.codec === 'H264') raw.stream.codec = 'auto';            // 1.5: HEVC when the device can play it
    if (raw.stream.keyframeSeconds === 3) raw.stream.keyframeSeconds = 30; // 1.5: keyframes on demand
  }
  // 1.7: embedding is on for everyone (any site may show the page in a frame; signing in
  // is still needed). A list of specific sites someone entered is kept.
  if (v < 3 && raw.security && typeof raw.security === 'object' && !String(raw.security.embedOrigins || '').trim()) raw.security.embedOrigins = '*';
  raw.version = CONFIG_VERSION;
  return true;
}

function normalize(raw) {
  const problems = [];
  const cfg = clone(DEFAULTS);
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const [p, rule] of Object.entries(SCHEMA)) {
    const v = get(src, p);
    if (v === undefined) continue;
    let c;
    if (p === 'network.iceServers') c = cleanIce(v);
    else c = check(rule, v);
    if (c === undefined) problems.push(`"${p}" had an unusable value and was reset to the default.`);
    else set(cfg, p, c);
  }
  if (src.launchApps !== undefined) {
    const la = cleanLaunchApps(src.launchApps);
    if (la) cfg.launchApps = la;
    else problems.push('"launchApps" was not a list; it was emptied.');
  }
  if (src.presets !== undefined) {
    const pr = cleanPresets(src.presets);
    if (pr && pr.length) cfg.presets = pr;
    else problems.push('"presets" had no usable entries; the default presets are used.');
  }
  return { cfg, problems };
}

class ConfigStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'config.json');
    this.listeners = new Set();
    this.problems = [];
    this.selfWriteAt = 0;
    fs.mkdirSync(dir, { recursive: true });
    this.load();
  }

  load() {
    let raw = null, missing = false;
    this.problems = [];
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^﻿/, '')); // some editors add a byte-order mark
    } catch (e) {
      if (e.code === 'ENOENT') missing = true;
      // A typo must never wipe someone's settings: keep their file, run on defaults, say so.
      else this.problems = [`config.json could not be read (${e.message}). Defaults are in use until it is fixed; the file was left as it is.`];
    }
    const migrated = migrate(raw);
    const { cfg, problems } = normalize(raw);
    if (raw) this.problems = problems;
    this.cfg = cfg;
    this.readOnly = !raw && !missing; // don't overwrite a file we couldn't read
    if (missing || migrated) this.save();
    return cfg;
  }

  save() {
    this.selfWriteAt = Date.now();
    if (this.readOnly) {
      // The user's file is broken; keep a copy before replacing it with working settings.
      try { fs.copyFileSync(this.file, `${this.file}.broken-${Date.now()}`); } catch { /* ignore */ }
      this.readOnly = false;
      this.problems = [];
    }
    fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 2));
  }

  get(p) { return p ? get(this.cfg, p) : this.cfg; }

  // Apply a set of {path: value} changes. Returns the list of paths that changed.
  update(changes) {
    const changed = [];
    for (const [p, v] of Object.entries(changes || {})) {
      if (p === 'presets') {
        const pr = cleanPresets(v);
        if (pr && pr.length) { this.cfg.presets = pr; changed.push(p); }
        continue;
      }
      if (p === 'launchApps') {
        const la = cleanLaunchApps(v);
        if (la && JSON.stringify(la) !== JSON.stringify(this.cfg.launchApps)) { this.cfg.launchApps = la; changed.push(p); }
        continue;
      }
      const rule = SCHEMA[p];
      if (!rule) continue;
      const c = p === 'network.iceServers' ? cleanIce(typeof v === 'string' ? safeJson(v) : v) : check(rule, v);
      if (c === undefined) continue;
      if (JSON.stringify(get(this.cfg, p)) !== JSON.stringify(c)) { set(this.cfg, p, c); changed.push(p); }
    }
    if (changed.length) { this.save(); this.emit(changed); }
    return changed;
  }

  reset() { this.cfg = clone(DEFAULTS); this.save(); this.emit(Object.keys(SCHEMA).concat('presets', 'launchApps')); }

  // Picks up hand edits to config.json while the app runs.
  watch() {
    let timer = null;
    try {
      fs.watch(this.dir, (ev, name) => {
        if (name !== 'config.json' || Date.now() - this.selfWriteAt < 1500) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          try { JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^﻿/, '')); } catch (e) {
            if (e.code === 'ENOENT') { this.save(); return; }
            // Half-typed edit: keep running on the current settings and report the mistake.
            this.problems = [`config.json has a mistake (${e.message}). The app keeps its current settings until the file is fixed.`];
            this.emit([], true);
            return;
          }
          const before = JSON.stringify(this.cfg);
          const prev = this.cfg;
          this.load();
          if (JSON.stringify(this.cfg) !== before) {
            const changed = Object.keys(SCHEMA).filter(p => JSON.stringify(get(prev, p)) !== JSON.stringify(get(this.cfg, p)));
            if (JSON.stringify(prev.presets) !== JSON.stringify(this.cfg.presets)) changed.push('presets');
            if (JSON.stringify(prev.launchApps) !== JSON.stringify(this.cfg.launchApps)) changed.push('launchApps');
            this.emit(changed, true);
          }
        }, 300);
      });
    } catch { /* watching is a convenience */ }
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(changed, fromFile = false) { for (const fn of this.listeners) { try { fn(changed, fromFile); } catch (e) { console.error(e); } } }
}

function safeJson(s) { try { return JSON.parse(s); } catch { return undefined; } }

// Height limit for a resolution name (0 = native).
function maxHeight(res) { return res === 'native' ? 0 : parseInt(res, 10) || 0; }

module.exports = { ConfigStore, DEFAULTS, SCHEMA, RESOLUTIONS, FPS, normalize, maxHeight, get, set, migrate, cleanLaunchApps };
