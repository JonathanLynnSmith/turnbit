require('./harness-env');
// First launch with nothing connected shows the Spotify setup steps once; a
// relaunch does not, and Settings > Connections > Run Setup Again reopens them.
delete process.env.TURNBIT_SKIP_SETUP;
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

app.disableHardwareAcceleration();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'turnbit-first-run-'));
app.setPath('userData', profile);
process.env.TURNBIT_BRIDGE_PORT = '4831';
require('../src/main');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await wait(25);
  }
  throw new Error(`Timed out: ${label}`);
}

app.whenReady().then(async () => {
  try {
    let win;
    await until(() => (win = BrowserWindow.getAllWindows()[0]), 'window');
    const run = (code) => win.webContents.executeJavaScript(code);
    const loaded = () =>
      until(
        () =>
          run(`typeof nav === 'object' && !!nav.current`).catch(() => false),
        'renderer ready',
      );
    await loaded();
    await until(
      () => run(`$('#settings').open`),
      'setup opens on first launch',
    );
    assert.equal(await run(`preferences.setupShown`), true);
    assert.equal(
      await run(`document.querySelectorAll('.setup-steps li').length`),
      4,
    );
    if (process.env.TURNBIT_SCREENSHOT)
      fs.writeFileSync(
        process.env.TURNBIT_SCREENSHOT,
        (await win.webContents.capturePage()).toPNG(),
      );

    win.webContents.reload();
    await loaded();
    await wait(500);
    assert.equal(
      await run(`$('#settings').open`),
      false,
      'setup shows only once',
    );

    // Without the backdrop, a press selects the row instead of revealing the menu.
    const choose = (find) =>
      run(
        `nav.current.selected = nav.current.rows.findIndex(${find}); selectItem();`,
      );
    await run(
      `savePreferences({ nowPlayingBackdrop: false }); showSettings();`,
    );
    await choose(`(row) => row.label === 'Connections'`);
    await until(
      () => run(`nav.current.title === 'Connections'`),
      'Connections page',
    );
    const labels = await run(`nav.current.rows.map((row) => row.label)`);
    assert.deepEqual(labels.slice(labels.indexOf('Back') + 1), [
      'Spotify',
      'Playback Device',
      'Dial',
      'Install Dial Plugin',
      'Run Setup Again',
    ]);
    await choose(`(row) => row.label === 'Run Setup Again'`);
    await until(
      () => run(`$('#settings').open`),
      'Run Setup Again reopens setup',
    );
    console.log(
      'First run: setup opens once on first launch, and Run Setup Again reopens it.',
    );
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
