// Builds the installer's window (installer/Setup.cs) with the C# compiler that comes with Windows.
//   npm run build:setup
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const NET = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';
const refs = ['WPF\\PresentationFramework.dll', 'WPF\\PresentationCore.dll', 'WPF\\WindowsBase.dll', 'System.Xaml.dll', 'System.dll', 'System.Core.dll'];
const r = spawnSync(path.join(NET, 'csc.exe'), [
  '/nologo', '/optimize', '/target:winexe', '/warnaserror', '/codepage:65001', '/out:installer\\beam-setup.exe',
  '/win32icon:assets\\icon.ico', '/win32manifest:installer\\setup.manifest',
  '/resource:installer\\window.xaml,window.xaml', '/resource:assets\\icon-512.png,icon.png',
  ...refs.map(x => `/r:${path.join(NET, x)}`), 'installer\\Setup.cs',
], { cwd: ROOT, encoding: 'utf8' });
process.stdout.write((r.stdout || '') + (r.stderr || ''));
if (r.status === 0) console.log('Built installer\\beam-setup.exe');
process.exit(r.status === null ? 1 : r.status);
