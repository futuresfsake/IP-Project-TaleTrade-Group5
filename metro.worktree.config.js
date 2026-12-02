// Local only (not part of the project): lets Metro run in this extra checkout of the repository,
// whose node_modules is a link to the main folder's. Metro does not follow links, so it is told
// where the real packages are. Delete this file when the extra checkout is removed.
const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const mainFolder = path.resolve('C:/IP-Project-TaleTrade-Group5');

module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [path.join(mainFolder, 'node_modules')],
  resolver: {
    nodeModulesPaths: [path.join(mainFolder, 'node_modules')],
  },
});
