// Which kind of computer this copy runs on. A copy run from source can pretend to be a Mac
// (BEAM_TEST_PLATFORM=darwin), so the Mac's screens and wording can be looked at on a PC. Only what is
// shown and offered follows that; code that calls into Windows or macOS asks process.platform itself.
'use strict';
let name = process.platform;
if (process.versions.electron) {
  const { app } = require('electron');
  if (app && !app.isPackaged && process.env.BEAM_TEST_PLATFORM) name = process.env.BEAM_TEST_PLATFORM;
}
module.exports = { MAC: name === 'darwin', WINDOWS: name === 'win32' };
