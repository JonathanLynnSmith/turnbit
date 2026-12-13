require('./harness-env');
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
app.disableHardwareAcceleration();
app.setPath(
  'userData',
  path.join(app.getPath('temp'), 'turnbit-zoom-layout-test'),
);
process.env.TURNBIT_BRIDGE_PORT = '4844';
require('./widget-profile')(app);
require('../src/main');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label) {
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    if (await check()) return;
    await wait(40);
  }
  throw new Error(`Timed out waiting for ${label}`);
}
function press(win, keyCode) {
  const normalized =
    { TAB: 'Tab', DOWN: 'Down', ENTER: 'Enter' }[keyCode] || keyCode;
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: normalized });
  if (normalized === 'Enter')
    win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: normalized });
}

app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows().length > 0, 'main window');
    let win = BrowserWindow.getAllWindows()[0];
    const run = (code) => win.webContents.executeJavaScript(code);
    await until(
      async () =>
        !win.webContents.isLoading() &&
        (await run(`typeof preferences !== 'undefined' && !!window.turnbit`)),
      'renderer bootstrap',
    );
    const old = win;
    void run('window.turnbit.windowMode(true)').catch(() => {});
    await until(() => {
      const next = BrowserWindow.getAllWindows()[0];
      if (next && next !== old) {
        win = next;
        return true;
      }
      return false;
    }, 'Window Mode window');
    await until(
      async () =>
        !win.webContents.isLoading() &&
        (await run(`preferences.windowMode === true`)),
      'Window Mode renderer',
    );

    async function resetPlayer() {
      await run(
        `savePreferences({nowPlayingOpens:'manual',visibility:{mode:'off',opacity:100,idleOpacity:0,timeout:10}});if(document.body.dataset.queueMode==='true')command('queue-mode');demo=true;playing=true;nav.reset(root());drawNavigation();showNow();`,
      );
      await until(
        () => run(`document.body.dataset.queueMode !== 'true'`),
        'Queue Mode off',
      );
      await until(
        () => run(`$('#radialBackdrop').hidden === false`),
        'Now Playing backdrop',
      );
      await until(
        () => run(`document.body.dataset.dialOverlay === 'false'`),
        'Browse overlay closed',
      );
      await wait(300);
    }

    async function reloadAtZoom(zoom) {
      const loaded = new Promise((resolve) =>
        win.webContents.once('did-finish-load', resolve),
      );
      win.webContents.reload();
      await loaded;
      await until(
        async () =>
          !win.webContents.isLoading() &&
          (await run(`typeof preferences !== 'undefined' && !!window.turnbit`)),
        'renderer reload',
      );
      win.setBounds({ x: 80, y: 80, width: 800, height: 600 });
      win.webContents.setZoomFactor(zoom);
      await until(() => {
        const { width, height } = win.getBounds();
        return width === 800 && height === 600;
      }, '800x600 test window');
      assert.equal(await win.webContents.getZoomFactor(), zoom);
      await wait(300);
    }

    async function focusMenuItem(id, label) {
      await until(
        () => run(`document.activeElement?.id === ${JSON.stringify(id)}`),
        `${label} keyboard focus`,
      );
      const state = await run(
        `(()=>{const e=$(${JSON.stringify(`#${id}`)}),r=e.getBoundingClientRect(),s=getComputedStyle(e),o=parseFloat(s.outlineWidth)+parseFloat(s.outlineOffset);return {focusVisible:e.matches(':focus-visible'),outlineStyle:s.outlineStyle,outlineWidth:parseFloat(s.outlineWidth),textDecorationLine:s.textDecorationLine,textDecorationThickness:s.textDecorationThickness,textUnderlineOffset:s.textUnderlineOffset,withinViewport:r.left-o>=0&&r.top-o>=0&&r.right+o<=innerWidth&&r.bottom+o<=innerHeight}})()`,
      );
      assert.equal(
        state.focusVisible,
        true,
        `${label} has visible keyboard focus`,
      );
      const hasVisibleOutline =
        state.outlineStyle !== 'none' && state.outlineWidth > 0;
      const hasVisibleUnderline =
        state.textDecorationLine.split(' ').includes('underline') &&
        parseFloat(state.textDecorationThickness) > 0 &&
        parseFloat(state.textUnderlineOffset) > 0;
      assert.ok(
        hasVisibleOutline || hasVisibleUnderline,
        `${label} has a visible outline or underline`,
      );
      assert.equal(state.withinViewport, true, `${label} focus is not clipped`);
      return state;
    }

    async function focusBrowse() {
      await run(
        `document.activeElement?.blur();document.body.tabIndex=-1;document.body.focus();`,
      );
      press(win, 'TAB');
      await focusMenuItem('radialBackdropBrowse', 'Browse');
      press(win, 'ENTER');
      await until(
        () => run(`document.body.dataset.dialOverlay === 'true'`),
        'Browse opened by Enter',
      );
      press(win, 'TAB');
      await focusMenuItem('radial-item-1', 'Browse first menu option');
    }

    async function focusMenuFromOverlay() {
      await run(
        `document.activeElement?.blur();document.body.tabIndex=-1;document.body.focus();`,
      );
      press(win, 'TAB');
      await until(
        () => run(`document.activeElement?.id === 'radialBackdropBrowse'`),
        'Browse return button focus',
      );
      press(win, 'TAB');
      await focusMenuItem('radial-item-1', 'Home menu option');
    }

    async function activateRow(index, downCount, expectedTitle) {
      for (let i = 0; i < downCount; i++) press(win, 'DOWN');
      await until(
        () =>
          run(
            `$('#radial-item-${index}')?.getAttribute('aria-selected') === 'true'`,
          ),
        `${expectedTitle} selected by ArrowDown`,
      );
      await wait(350);
      await focusMenuItem(`radial-item-${index}`, expectedTitle);
      press(win, 'ENTER');
      await until(
        () => run(`nav.current.title === ${JSON.stringify(expectedTitle)}`),
        `${expectedTitle} activated by Enter`,
      );
    }

    for (const zoom of [1, 1.25, 1.5, 2]) {
      await reloadAtZoom(zoom);
      await resetPlayer();
      await focusBrowse();
      await activateRow(3, 2, 'Up Next');

      await run(`nav.reset(root());drawNavigation();`);
      await focusMenuFromOverlay();
      await activateRow(4, 3, 'Settings');
      console.log(
        `Zoom ${zoom}x: Browse, Up Next, Settings keyboard checks passed`,
      );
    }
    console.log(
      'Zoom layout accessibility checks passed at 100%, 125%, 150%, and 200%.',
    );
    app.quit();
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
