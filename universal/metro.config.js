const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The shapes of the pictures are the website's own, so the app reads that one folder too.
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, "../web/lib/look")];

module.exports = config;
