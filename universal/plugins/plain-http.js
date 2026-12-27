const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

/**
 * Android refuses plain http in a release build, and a hevy2garmin on a computer at home often has no
 * certificate. src/lib/address.ts accepts plain http only for an address inside such a network.
 */
module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$["android:usesCleartextTraffic"] = "true";
    return c;
  });
