const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const captureSource = `${path.resolve(__dirname, '../packages/game-capture-globe/src')}${path.sep}`;
const battleshipSource = `${path.resolve(__dirname, '../packages/game-battleship/src')}${path.sep}`;
const multiplayerClientSource = `${path.resolve(__dirname, '../packages/multiplayer-client/src')}${path.sep}`;

// The authoritative package is compiled as NodeNext for the LAN server, so
// its source uses explicit `.js` specifiers. Metro consumes the TypeScript
// source through the react-native export and needs those relative specifiers
// mapped back to the source filenames.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if ((context.originModulePath.startsWith(captureSource)
      || context.originModulePath.startsWith(battleshipSource)
      || context.originModulePath.startsWith(multiplayerClientSource))
    && /^\.{1,2}\//.test(moduleName)
    && moduleName.endsWith('.js')) {
    return context.resolveRequest(context, moduleName.slice(0, -3), platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
