const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const plugin = require('../src/desktop/ulanzi-plugin');
const { installPlugin } = require('../scripts/install-plugin');

const A = 'a'.repeat(64),
  B = 'b'.repeat(64);

test('the token script round-trips, and anything else reads as no token', () => {
  const token = plugin.newToken();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(plugin.newToken(), token, 'each install gets its own token');
  assert.equal(plugin.parseToken(plugin.tokenScript(token)), token);
  for (const text of [
    '',
    'globalThis.TURNBIT_BRIDGE_TOKEN = undefined;',
    "TURNBIT_BRIDGE_TOKEN = 'short'",
  ])
    assert.equal(plugin.parseToken(text), null);
});

test('the token check accepts only the installed token, and picks up a reinstall', () => {
  let installed = A,
    reads = 0,
    now = 0;
  const check = plugin.createTokenCheck(
    () => (reads++, installed),
    () => now,
  );
  assert.equal(check(A), true);
  for (const bad of [undefined, '', 'A'.repeat(64), A.slice(1), B])
    assert.equal(check(bad), false);
  installed = B;
  assert.equal(
    check(B),
    false,
    'a new token is not re-read more than once a second',
  );
  now = 1000;
  assert.equal(check(B), true, 'then the reinstalled token is accepted');
  assert.equal(check(A), false, 'and the old one no longer is');
  const none = plugin.createTokenCheck(
    () => null,
    () => 5000,
  );
  assert.equal(
    none(A),
    false,
    'with no plugin installed, nothing from a page is accepted',
  );
  assert.ok(reads >= 2);
});

test("Ulanzi Studio's plugin folder is known on Windows and macOS only", () => {
  assert.equal(
    plugin.defaultPluginsDirectory({
      platform: 'win32',
      env: { APPDATA: 'appdata-folder' },
    }),
    path.join('appdata-folder', 'Ulanzi', 'UlanziDeck', 'Plugins'),
  );
  assert.match(
    plugin.defaultPluginsDirectory({
      platform: 'darwin',
      env: {},
      home: '/Users/x',
    }),
    /Ulanzi.UlanziDeck.Plugins$/,
  );
  assert.equal(
    plugin.defaultPluginsDirectory({
      platform: 'linux',
      env: {},
      home: '/home/x',
    }),
    null,
  );
});

test('installing writes a token beside the plugin, and an update keeps it', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turnbit-token-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const plugins = path.join(dir, 'Plugins'),
    source = path.join(dir, 'source');
  fs.mkdirSync(plugins);
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'app.js'), 'one');
  const first = installPlugin(plugins, source);
  assert.equal(plugin.readToken(first.destination), first.token);
  assert.equal(plugin.readInstalledToken(plugins), first.token);
  assert.equal(
    fs.existsSync(path.join(source, plugin.TOKEN_FILE)),
    false,
    'the source copy never gets a token',
  );
  const update = installPlugin(plugins, source);
  assert.equal(
    update.token,
    first.token,
    'an update keeps the token a running Studio already has',
  );
});

test('the plugin page loads its token before app.js and sends it with each event', async () => {
  const dir = path.join(
    __dirname,
    '../ulanzi-plugin/com.turnbit.spotify.ulanziPlugin',
  );
  const html = fs.readFileSync(path.join(dir, 'app.html'), 'utf8');
  assert.ok(
    html.indexOf('bridge-token.js') >= 0 &&
      html.indexOf('bridge-token.js') < html.indexOf('app.js'),
  );
  const sent = [];
  const ud = { connect() {}, websocket: { readyState: 1 } };
  for (const name of [
    'onConnected',
    'onKeyDown',
    'onKeyUp',
    'onRun',
    'onDialDown',
    'onDialUp',
    'onDialRotate',
  ])
    ud[name] = (fn) => (ud['_' + name] = fn);
  const context = {
    $UD: ud,
    fetch: async (_, options) => (sent.push(options.headers), { ok: true }),
    AbortSignal,
    WebSocket: { OPEN: 1 },
    setTimeout,
    clearTimeout,
    setInterval: () => {},
    console,
  };
  vm.createContext(context);
  vm.runInContext(plugin.tokenScript(A), context);
  vm.runInContext(fs.readFileSync(path.join(dir, 'app.js'), 'utf8'), context);
  ud._onDialRotate({ rotateEvent: 'right' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent[0]['X-Turnbit-Token'], A);
});
