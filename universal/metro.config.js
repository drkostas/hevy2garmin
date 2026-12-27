const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The shapes of the pictures and the loop of a sync are the website's own, so the app reads that folder too.
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, "../web/lib")];

module.exports = config;
