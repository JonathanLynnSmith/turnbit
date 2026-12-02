const fs = require('node:fs');
const path = require('node:path');

const plugin = require('../src/desktop/ulanzi-plugin');

function defaultPluginsDirectory() {
  const directory = plugin.defaultPluginsDirectory();
  if (directory) return directory;
  throw new Error(`Unsupported platform: ${process.platform}. Pass the plugins directory explicitly: node scripts/install-plugin.js "<path>"`);
}

function installPlugin(pluginsDirectory, source = path.join(__dirname, '..', 'ulanzi-plugin', 'com.turnbit.spotify.ulanziPlugin')) {
  pluginsDirectory = path.resolve(pluginsDirectory);
  if (!fs.existsSync(pluginsDirectory) || !fs.statSync(pluginsDirectory).isDirectory()) {
    throw new Error(`Ulanzi Studio plugin folder not found: ${pluginsDirectory}. Install Studio or pass a directory: node scripts/install-plugin.js "<path>"`);
  }
  const name = plugin.PLUGIN_NAME;
  const destination = path.join(pluginsDirectory, name);
  // Stage and back up outside Plugins so Studio cannot load a second copy of the same UUID.
  const staging = fs.mkdtempSync(path.join(path.dirname(pluginsDirectory), '.turnbit-install-'));
  let backup;
  try {
    const prepared = path.join(staging, name);
    fs.cpSync(source, prepared, { recursive: true });
    // turnbit only accepts the plugin's requests with this token. An update keeps the
    // installed token, so a running Studio keeps working until it is restarted.
    const token = plugin.readToken(destination) || plugin.newToken();
    fs.writeFileSync(path.join(prepared, plugin.TOKEN_FILE), plugin.tokenScript(token));
    if (fs.existsSync(destination)) {
      const backups = path.join(path.dirname(pluginsDirectory), 'turnbit-plugin-backups');
      fs.mkdirSync(backups, { recursive: true });
      backup = path.join(fs.mkdtempSync(path.join(backups, 'install-')), name);
      fs.renameSync(destination, backup);
    }
    try { fs.renameSync(prepared, destination); }
    catch (error) { if (backup) fs.renameSync(backup, destination); throw error; }
    return { destination, backup, token };
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

if (require.main === module) {
  try {
    const { destination, backup } = installPlugin(process.argv[2] || defaultPluginsDirectory());
    if (backup) console.log(`Previous plugin backed up to ${backup}`);
    console.log(`Installed turnbit plugin at ${destination}`);
    console.log('Restart Ulanzi Studio, then assign the turnbit actions to your D100H.');
    if (path.resolve(process.argv[2] || defaultPluginsDirectory()) !== path.resolve(plugin.defaultPluginsDirectory() || ''))
      console.log("turnbit reads the plugin's token from Ulanzi Studio's usual folder, so a plugin installed elsewhere will be refused.");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { installPlugin };
