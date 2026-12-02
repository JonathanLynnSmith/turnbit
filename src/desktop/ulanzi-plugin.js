const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The Ulanzi plugin is a web page that Ulanzi Studio runs from a local file, so
// its requests to the bridge carry a browser Origin header. A web page anywhere
// can send the same header (a sandboxed frame sends `null`), so the header alone
// cannot tell the plugin from a website. Installing the plugin writes a random
// token beside it; the plugin sends it with every request, and turnbit reads it
// from the installed plugin to check. A website cannot read that file.
const PLUGIN_NAME = 'com.turnbit.spotify.ulanziPlugin';
const TOKEN_FILE = 'bridge-token.js';
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

// Where Ulanzi Studio looks for plugins, or null where Studio does not run.
function defaultPluginsDirectory({
  platform = process.platform,
  env = process.env,
  home = os.homedir(),
} = {}) {
  if (platform === 'win32' && env.APPDATA)
    return path.join(env.APPDATA, 'Ulanzi', 'UlanziDeck', 'Plugins');
  if (platform === 'darwin')
    return path.join(
      home,
      'Library',
      'Application Support',
      'Ulanzi',
      'UlanziDeck',
      'Plugins',
    );
  return null;
}

const newToken = () => crypto.randomBytes(32).toString('hex');

// Loaded by the plugin page before app.js.
function tokenScript(token) {
  return `// Written when the plugin was installed. turnbit only accepts commands from a page that has it.\nglobalThis.TURNBIT_BRIDGE_TOKEN = '${token}';\n`;
}

function parseToken(text) {
  const match = /TURNBIT_BRIDGE_TOKEN\s*=\s*'([0-9a-f]{64})'/.exec(
    String(text || ''),
  );
  return match ? match[1] : null;
}

// The token of the plugin installed in pluginDirectory, or null if there is none.
function readToken(pluginDirectory) {
  try {
    return parseToken(
      fs.readFileSync(path.join(pluginDirectory, TOKEN_FILE), 'utf8'),
    );
  } catch {
    return null;
  }
}

function readInstalledToken(pluginsDirectory = defaultPluginsDirectory()) {
  return pluginsDirectory
    ? readToken(path.join(pluginsDirectory, PLUGIN_NAME))
    : null;
}

// The plugin's files. A packaged build unpacks them beside app.asar so they can be copied.
const PLUGIN_SOURCE = path
  .join(__dirname, '..', '..', 'ulanzi-plugin', PLUGIN_NAME)
  .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

// Installs or updates the plugin in pluginsDirectory, keeping an installed
// plugin's token so a running Studio keeps working until it restarts.
function installPlugin(pluginsDirectory, source = PLUGIN_SOURCE) {
  if (!pluginsDirectory)
    throw new Error('Ulanzi Studio is not available on this system.');
  pluginsDirectory = path.resolve(pluginsDirectory);
  if (
    !fs.existsSync(pluginsDirectory) ||
    !fs.statSync(pluginsDirectory).isDirectory()
  )
    throw new Error(
      `Ulanzi Studio's plugin folder was not found (${pluginsDirectory}). Install Ulanzi Studio first.`,
    );
  const destination = path.join(pluginsDirectory, PLUGIN_NAME);
  // Stage and back up outside Plugins so Studio cannot load a second copy of the same UUID.
  const staging = fs.mkdtempSync(
    path.join(path.dirname(pluginsDirectory), '.turnbit-install-'),
  );
  let backup;
  try {
    const prepared = path.join(staging, PLUGIN_NAME);
    fs.cpSync(source, prepared, { recursive: true });
    const token = readToken(destination) || newToken();
    fs.writeFileSync(path.join(prepared, TOKEN_FILE), tokenScript(token));
    if (fs.existsSync(destination)) {
      const backups = path.join(
        path.dirname(pluginsDirectory),
        'turnbit-plugin-backups',
      );
      fs.mkdirSync(backups, { recursive: true });
      backup = path.join(
        fs.mkdtempSync(path.join(backups, 'install-')),
        PLUGIN_NAME,
      );
      fs.renameSync(destination, backup);
    }
    try {
      fs.renameSync(prepared, destination);
    } catch (error) {
      if (backup) fs.renameSync(backup, destination);
      throw error;
    }
    return { destination, backup, token };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

const same = (a, b) =>
  !!a && !!b && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Returns a check for the token a request presents. A reinstall writes a new
// token, so a token that does not match makes it read the file again, at most
// once a second, rather than needing turnbit restarted.
function createTokenCheck(read = () => readInstalledToken(), now = Date.now) {
  let token = read(),
    readAt = now();
  return (candidate) => {
    if (typeof candidate !== 'string' || !TOKEN_PATTERN.test(candidate))
      return false;
    if (same(candidate, token)) return true;
    if (now() - readAt < 1000) return false;
    token = read();
    readAt = now();
    return same(candidate, token);
  };
}

module.exports = {
  PLUGIN_NAME,
  TOKEN_FILE,
  defaultPluginsDirectory,
  newToken,
  tokenScript,
  parseToken,
  readToken,
  readInstalledToken,
  createTokenCheck,
  installPlugin,
};
