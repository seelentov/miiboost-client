// Signs release builds with keystore/miiboost-release.jks (repo root, gitignored).
// Without keystore/keystore.properties the release build falls back to the debug key.
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `
        release {
            def ksProps = new Properties()
            def ksFile = rootProject.file('../../../keystore/keystore.properties')
            if (ksFile.exists()) {
                ksFile.withInputStream { ksProps.load(it) }
                storeFile rootProject.file('../../../keystore/' + ksProps['storeFile'])
                storePassword ksProps['storePassword']
                keyAlias ksProps['keyAlias']
                keyPassword ksProps['keyPassword']
            }
        }`;

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes("keystore/keystore.properties")) return cfg;
    const debugBlock = /(signingConfigs \{\n\s+debug \{[^}]*\})/;
    const releaseUse = /(release \{\n(?:\s*\/\/.*\n)*\s*)signingConfig signingConfigs\.debug/;
    if (!debugBlock.test(g) || !releaseUse.test(g)) throw new Error('withReleaseSigning: app/build.gradle layout changed');
    g = g.replace(debugBlock, `$1${RELEASE_SIGNING}`);
    g = g.replace(
      releaseUse,
      "$1signingConfig rootProject.file('../../../keystore/keystore.properties').exists() ? signingConfigs.release : signingConfigs.debug"
    );
    cfg.modResults.contents = g;
    return cfg;
  });
