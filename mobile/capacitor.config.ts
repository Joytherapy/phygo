import type { CapacitorConfig } from '@capacitor/cli'

// PHYGO for iOS and Android: a native shell around the same web app that runs
// on Vercel. The shell loads the live site, so every web release reaches the
// apps without a store update; native-only features (Pencil double-tap,
// "Open in PHYGO" from the Share Sheet, push notifications) are added as
// small Capacitor plugins on top.
//
// appId is the permanent store identifier once the first build is uploaded:
// "app.phygo" follows the phygo.app domain used in the site metadata. Change
// it before the first upload if the brand domain changes.
const config: CapacitorConfig = {
  appId: 'app.phygo',
  appName: 'PHYGO',
  webDir: 'www',
  // Identifies the shell to the web app (e.g. to hide web-only install tips).
  appendUserAgent: 'PhygoApp',
  server: {
    url: process.env.PHYGO_APP_URL ?? 'https://phygo.vercel.app',
    // Shown by the shell when the site cannot be reached (offline at launch).
    errorPath: 'offline.html',
  },
  ios: {
    contentInset: 'automatic',
    // The iPad gets the full tablet layout, not the iPhone one.
    preferredContentMode: 'recommended',
  },
  android: {
    webContentsDebuggingEnabled: false,
  },
}

export default config
