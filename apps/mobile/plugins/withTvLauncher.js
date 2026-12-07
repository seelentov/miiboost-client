// Android TV: shows the app in the TV launcher (LEANBACK_LAUNCHER + a 320x180 dp banner) and declares that
// a touchscreen isn't required, so it installs and runs on TVs driven by a remote.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const withBannerFile = (config) =>
  withDangerousMod(config, [
    'android',
    (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/drawable-xhdpi');
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'assets/tv-banner.png'), path.join(dir, 'tv_banner.png'));
      return cfg;
    },
  ]);

const withLeanback = (config) =>
  withAndroidManifest(config, (cfg) => {
    const m = cfg.modResults.manifest;
    const features = (m['uses-feature'] ??= []);
    for (const name of ['android.hardware.touchscreen', 'android.software.leanback']) {
      if (!features.some((f) => f.$['android:name'] === name)) features.push({ $: { 'android:name': name, 'android:required': 'false' } });
    }
    const app = m.application[0];
    app.$['android:banner'] = '@drawable/tv_banner';
    for (const act of app.activity ?? []) {
      for (const filter of act['intent-filter'] ?? []) {
        const cats = filter.category ?? [];
        const isLauncher = cats.some((c) => c.$['android:name'] === 'android.intent.category.LAUNCHER');
        if (isLauncher && !cats.some((c) => c.$['android:name'] === 'android.intent.category.LEANBACK_LAUNCHER')) {
          cats.push({ $: { 'android:name': 'android.intent.category.LEANBACK_LAUNCHER' } });
        }
      }
    }
    return cfg;
  });

module.exports = (config) => withLeanback(withBannerFile(config));
