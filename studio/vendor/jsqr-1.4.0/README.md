# jsQR 1.4.0 (vendored)

The trainer site's QR decoder for **Scan a code** on Open a link (Plan 086 slice 5; judge, 2026-11-29). Safari on iPhone and iPad has no built-in detector, and `qr-code.js` only encodes.

- Source: npm package `jsqr` 1.4.0, file `dist/jsQR.js`, copied byte for byte (a UMD that sets `window.jsQR`).
- Licence: Apache-2.0 (`LICENSE` here); attribution in the repository's `NOTICE.md`.
- SHA-256: `bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859` (256,885 bytes). `studio/test/dist.test.mjs` pins it. It is the same file the relay's tests already decode with (`services/trainer-relay/package.json`).
- Loaded only when the trainer taps Scan a code (`TauriferStudioAssets.decoder`), and only where the browser has no `BarcodeDetector`. Precached by the site's service worker with the rest of the inventory (`lazy`). Never part of the app.
- Frames are read from the camera into a canvas and decoded on the device; no frame is kept or sent.

To update: replace the file with another release's `dist/jsQR.js`, change the directory name, the hash in this file and in the test, and move `REVISION` in `studio/studio-assets.js`.
