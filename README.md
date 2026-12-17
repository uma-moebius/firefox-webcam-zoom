<p align="center"><a href="docs/README.ja.md">日本語</a> · English</p>

<div align="center">
  <img src="icons/icon-128.png" width="72" height="72" alt="Webcam Zoom icon" />
  <h1>Webcam Zoom</h1>
  <p>Zoom and crop your webcam video inside video call pages in Firefox.<br />All processing stays in your browser and is never sent anywhere.</p>
</div>

<p align="center">
  <img src="docs/screenshot.png" alt="Control panel" width="520" />
</p>

## Usage

1. Open a video call site and click the Webcam Zoom toolbar icon.
2. The control panel appears in the top-right corner of the page. Click the icon again to show or hide it.
3. Drag the frame in the preview to move the crop area, or drag its corners to resize it.
4. Use − / + to zoom (1–5×, 10 segments). Choose the output aspect ratio with the ratio icons, flip the image with the mirror icon, or press reset to return to the initial state.
5. Click outside the panel or press Esc to hide it. To stop using it on the current site, click "Disable on this site".

The framing is saved automatically and shared across all sites. Enabling the extension while the camera is already active, or disabling a site during a call, takes effect on the next camera request; turn the camera off and on in the call app or reload the page for the change to apply.

The panel language follows your browser's language setting (English or Japanese).

## Installation

Requires desktop Firefox 142 or later. The extension is not yet published on AMO, so load it as a temporary add-on.

1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on…" and choose `manifest.json`.
3. Reload the video call page.

## Privacy and permissions

Camera frames are processed in a canvas inside your browser and are never stored or sent. There is no network communication, analytics, or telemetry. The only data saved is your settings in `browser.storage.local` (the shared framing and each site's enabled/panel state).

The only permissions are `storage` and `https://*/*` (to replace `getUserMedia` and show the panel). `data_collection_permissions` is set to `none`.

<details>
<summary>Development, project structure, and limitations</summary>

### Development

No build step. Requires Node.js 22.19+ and Firefox. GitHub Actions runs the same checks.

```sh
npm ci
npm test
npm run lint
npm run build
```

### Project structure

```
manifest.json
_locales/
  en/messages.json / ja/messages.json
src/
  background.js  Toggles the site state and panel visibility when the toolbar icon is clicked
  settings.js    Defaults, normalization, and crop math for framing and site settings
  panel.js       Control panel UI, preview drawing, and crop interactions
  content.js     Reads/writes settings, syncs the page, and controls the panel
  page-patch.js  Wraps getUserMedia and replaces the video track via canvas
icons/
  icon.svg / icon-{16,32,48,96,128}.png
docs/
  screenshot.png / README.ja.md
test/
  *.test.mjs / fixtures/
.github/workflows/ci.yml
package.json / web-ext-config.mjs
```

### Limitations

- Only top-level HTTPS pages are supported (plain HTTP pages and iframes are not).
- Cameras started before the extension is enabled, or acquired before settings load (within about 1 second), cannot be replaced.
- Does not work in apps outside the browser or as a virtual camera device.

</details>

Before release, finalize `version` and `browser_specific_settings.gecko.id`, and check with `web-ext lint` and a real Firefox installation.
