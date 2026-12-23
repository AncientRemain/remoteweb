// Draws the background of the Mac installer's window in the two sizes macOS wants. Runs before the Mac app is built,
// on the Mac, so the text has the Mac's own letters.
//   npx electron scripts/mac-window.js [look] [file without .png]
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(process.argv.findIndex(a => a.endsWith('mac-window.js')) + 1);
const look = args[0] || 'dark';
const out = path.resolve(args[1] || path.join(__dirname, '..', 'installer', 'mac-window'));

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 660, height: 440, webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, '..', 'installer', 'mac-window.html'), { query: { look } });
  const page = win.webContents.debugger;
  page.attach();
  for (const scale of [1, 2]) {
    await page.sendCommand('Emulation.setDeviceMetricsOverride', { width: 660, height: 440, deviceScaleFactor: scale, mobile: false });
    const { data } = await page.sendCommand('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${out}${scale === 2 ? '@2x' : ''}.png`, Buffer.from(data, 'base64'));
  }
  console.log(`Drew ${out}.png and ${path.basename(out)}@2x.png`);
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
