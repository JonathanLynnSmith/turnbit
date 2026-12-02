const path = require('node:path');

const plugin = require('../src/desktop/ulanzi-plugin');
const { installPlugin } = plugin;

function defaultPluginsDirectory() {
  const directory = plugin.defaultPluginsDirectory();
  if (directory) return directory;
  throw new Error(`Unsupported platform: ${process.platform}. Pass the plugins directory explicitly: node scripts/install-plugin.js "<path>"`);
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
