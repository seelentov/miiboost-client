// Stores the .so files compressed in the APK (expo.useLegacyPackaging): the APK is downloaded from the
// site, and Xray's Go library alone is ~33 MB per ABI uncompressed (about a third zipped).
const { withGradleProperties } = require('expo/config-plugins');

module.exports = (config) =>
  withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter((p) => !(p.type === 'property' && p.key === 'expo.useLegacyPackaging'));
    cfg.modResults.push({ type: 'property', key: 'expo.useLegacyPackaging', value: 'true' });
    return cfg;
  });
