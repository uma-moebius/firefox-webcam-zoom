import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const extensionId = manifest.browser_specific_settings.gecko.id;

const testPage = `<!doctype html>
<meta charset="utf-8">
<title>Webcam Zoom test</title>
<video id="video" autoplay muted playsinline></video>
<script>
  window.__meta = null;
  window.__stream = null;
  navigator.mediaDevices
    .getUserMedia({ video: true, audio: true })
    .then((stream) => {
      window.__stream = stream;
      document.getElementById('video').srcObject = stream;
      window.__meta = {
        tracks: stream.getTracks().map((track) => ({
          kind: track.kind,
          label: track.label,
          settings: track.getSettings(),
        })),
      };
    })
    .catch((error) => {
      window.__meta = { error: error.name + ': ' + error.message };
    });
</script>`;

const noCameraPage = `<!doctype html>
<meta charset="utf-8">
<title>Webcam Zoom no camera test</title>`;

function findFirefox() {
  const candidates = [
    process.env.FIREFOX_BINARY,
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/usr/bin/firefox',
    '/usr/local/bin/firefox',
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate));
}

const track = (meta, kind) => meta.tracks.find((entry) => entry.kind === kind);

test('extension smoke test in headless Firefox', { timeout: 120_000 }, async () => {
  const firefoxBinary = findFirefox();
  assert.ok(firefoxBinary, 'Firefox binary not found; set FIREFOX_BINARY');
  const geckodriver = path.join(root, 'node_modules', '.bin', 'geckodriver');
  assert.ok(fs.existsSync(geckodriver), 'geckodriver not installed; run npm install');

  const server = https.createServer(
    {
      key: fs.readFileSync(path.join(root, 'test/fixtures/localhost-key.pem')),
      cert: fs.readFileSync(path.join(root, 'test/fixtures/localhost-cert.pem')),
    },
    (request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(request.url === '/no-camera' ? noCameraPage : testPage);
    },
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `https://127.0.0.1:${server.address().port}`;
  const siteKey = `site:${origin}`;

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-zoom-ext-'));
  for (const item of ['manifest.json', '_locales', 'src', 'icons', 'LICENSE']) {
    fs.cpSync(path.join(root, item), path.join(stagingDir, item), { recursive: true });
  }

  const options = new firefox.Options();
  options.setBinary(firefoxBinary);
  options.addArguments('-headless');
  options.setPreference('media.navigator.streams.fake', true);
  options.setPreference('media.navigator.permission.disabled', true);
  const service = new firefox.ServiceBuilder(geckodriver);

  process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = '1';
  const driver = await new Builder()
    .forBrowser('firefox')
    .setCapability('acceptInsecureCerts', true)
    .setFirefoxOptions(options)
    .setFirefoxService(service)
    .build();

  let bgUrl;

  async function setStorage(values) {
    await driver.get(bgUrl);
    const error = await driver.executeAsyncScript(
      `const done = arguments[arguments.length - 1];
       browser.storage.local.set(arguments[0]).then(() => done(null), (e) => done(String(e)));`,
      values,
    );
    assert.equal(error, null);
  }

  async function clearStorage() {
    await driver.get(bgUrl);
    await driver.executeAsyncScript(
      `const done = arguments[arguments.length - 1]; browser.storage.local.clear().then(() => done());`,
    );
  }

  async function readStorage() {
    await driver.get(bgUrl);
    return driver.executeAsyncScript(
      `const done = arguments[arguments.length - 1]; browser.storage.local.get(null).then(done);`,
    );
  }

  async function openTestPage() {
    await driver.get(`${origin}/`);
    await driver.wait(
      async () => (await driver.executeScript('return window.__meta !== null')) === true,
      15_000,
    );
    return driver.executeScript('return window.__meta');
  }

  async function waitForPanel() {
    await driver.wait(
      async () =>
        (await driver.executeScript(
          `const host = document.getElementById('webcam-zoom-host');
           return !!(host && host.shadowRoot && host.shadowRoot.querySelector('.panel'));`,
        )) === true,
      10_000,
    );
  }

  async function panelState() {
    return driver.executeScript(`
      const host = document.getElementById('webcam-zoom-host');
      if (!host || !host.shadowRoot) return null;
      const shadow = host.shadowRoot;
      const aspect = Array.from(shadow.querySelectorAll('.aspect-btn')).map((button) => ({
        aspect: button.dataset.aspect,
        checked: button.getAttribute('aria-checked'),
        role: button.getAttribute('role'),
        tabIndex: button.tabIndex,
      }));
      const canvas = shadow.querySelector('canvas');
      return {
        label: shadow.querySelector('.panel').getAttribute('aria-label'),
        radiogroup: shadow.querySelector('.aspect-group').getAttribute('role'),
        aspect,
        zoomOut: {
          label: shadow.querySelector('[data-act="zoom-out"]').getAttribute('aria-label'),
          disabled: shadow.querySelector('[data-act="zoom-out"]').disabled,
        },
        zoomIn: {
          label: shadow.querySelector('[data-act="zoom-in"]').getAttribute('aria-label'),
          disabled: shadow.querySelector('[data-act="zoom-in"]').disabled,
        },
        mirror: {
          label: shadow.querySelector('[data-act="mirror"]').getAttribute('aria-label'),
          pressed: shadow.querySelector('[data-act="mirror"]').getAttribute('aria-pressed'),
        },
        waitingHidden: shadow.querySelector('.waiting').hidden,
        zoomText: shadow.querySelector('.zoom-value').textContent,
        segments: shadow.querySelectorAll('.segments-base span').length,
        disableText: shadow.querySelector('.disable-btn').textContent.trim(),
        canvasSize: [canvas.width, canvas.height],
      };
    `);
  }

  async function clickInPanel(selector) {
    await driver.executeScript(
      `document.getElementById('webcam-zoom-host').shadowRoot.querySelector(arguments[0]).click();`,
      selector,
    );
  }

  async function waitForPanelToDisappear() {
    await driver.wait(
      async () =>
        (await driver.executeScript("return !document.getElementById('webcam-zoom-host');")) === true,
      5_000,
    );
  }

  try {
    await driver.installWebExtension(stagingDir, { permanent: false });

    await driver.setContext(firefox.Context.CHROME);
    const hostUuid = await driver.executeScript(
      `return WebExtensionPolicy.getByID(arguments[0]).mozExtensionHostname;`,
      extensionId,
    );
    await driver.setContext(firefox.Context.CONTENT);
    bgUrl = `moz-extension://${hostUuid}/_generated_background_page.html`;

    await driver.get(bgUrl);
    const backgroundInfo = await driver.executeScript(`
      return {
        name: browser.runtime.getManifest().name,
        description: browser.runtime.getManifest().description,
        disableSite: browser.i18n.getMessage('disableSite'),
        zoomValue: browser.i18n.getMessage('zoomValue', ['2']),
      };
    `);
    assert.equal(backgroundInfo.name, 'Webcam Zoom');
    assert.match(backgroundInfo.description, /^Zoom and crop your webcam/);
    assert.equal(backgroundInfo.disableSite, 'Disable on this site');
    assert.equal(backgroundInfo.zoomValue, 'Zoom 2×');

    // Disabled site: raw camera pass-through, no panel.
    await clearStorage();
    const rawMeta = await openTestPage();
    assert.equal(rawMeta.error, undefined);
    const rawVideo = track(rawMeta, 'video');
    const rawAudio = track(rawMeta, 'audio');
    assert.equal(rawVideo.label, 'Default Video Device');
    assert.equal(rawAudio.label, 'Default Audio Device');
    assert.equal(rawVideo.settings.width, 640);
    assert.equal(rawVideo.settings.height, 480);
    assert.equal(
      await driver.executeScript("return !document.getElementById('webcam-zoom-host');"),
      true,
    );

    // Enabled site: canvas video track, untouched audio track, panel visible in English.
    await setStorage({ [siteKey]: { enabled: true, panelOpen: true } });
    const enabledMeta = await openTestPage();
    await waitForPanel();
    await driver.wait(
      async () =>
        (await driver.executeScript(
          `const host = document.getElementById('webcam-zoom-host');
           return host.shadowRoot.querySelector('.waiting').hidden === true;`,
        )) === true,
      10_000,
    );

    const processedVideo = track(enabledMeta, 'video');
    const processedAudio = track(enabledMeta, 'audio');
    assert.notEqual(processedVideo.label, rawVideo.label);
    assert.equal(processedVideo.settings.width, 640);
    assert.equal(processedVideo.settings.height, 480);
    assert.equal(processedAudio.label, rawAudio.label);
    assert.equal(processedAudio.settings.channelCount, rawAudio.settings.channelCount);
    assert.equal(processedAudio.settings.echoCancellation, rawAudio.settings.echoCancellation);
    assert.equal(processedAudio.settings.noiseSuppression, rawAudio.settings.noiseSuppression);

    let state = await panelState();
    assert.equal(state.label, 'Webcam Zoom controls');
    assert.equal(state.radiogroup, 'radiogroup');
    assert.equal(state.aspect.length, 5);
    assert.ok(state.aspect.every((entry) => entry.role === 'radio'));
    assert.equal(state.aspect.filter((entry) => entry.checked === 'true').map((e) => e.aspect).join(), 'source');
    assert.equal(state.aspect.find((entry) => entry.aspect === 'source').tabIndex, 0);
    assert.ok(state.aspect.filter((entry) => entry.aspect !== 'source').every((entry) => entry.tabIndex === -1));
    assert.equal(state.zoomOut.label, 'Zoom out');
    assert.equal(state.zoomOut.disabled, true);
    assert.equal(state.zoomIn.label, 'Zoom in');
    assert.equal(state.zoomIn.disabled, false);
    assert.equal(state.mirror.label, 'Flip horizontally');
    assert.equal(state.mirror.pressed, 'false');
    assert.equal(state.waitingHidden, true);
    assert.equal(state.zoomText, 'Zoom 1×');
    assert.equal(state.segments, 10);
    assert.equal(state.disableText, 'Disable on this site');
    assert.deepEqual(state.canvasSize, [320, 240]);

    // Zoom steps use geometric spacing and animate via classes.
    await clickInPanel('[data-act="zoom-in"]');
    assert.equal((await panelState()).zoomText, 'Zoom 1.17×');
    await clickInPanel('[data-act="zoom-in"]');
    assert.equal((await panelState()).zoomText, 'Zoom 1.38×');
    await clickInPanel('[data-act="zoom-out"]');
    assert.equal((await panelState()).zoomText, 'Zoom 1.17×');
    await clickInPanel('[data-act="zoom-in"]');
    assert.equal((await panelState()).zoomText, 'Zoom 1.38×');

    // Aspect ratio updates the output track size.
    await clickInPanel('.aspect-btn[data-aspect="1:1"]');
    await driver.wait(
      async () => {
        const settings = await driver.executeScript(
          'return window.__stream.getVideoTracks()[0].getSettings();',
        );
        return settings.width === 480 && settings.height === 480;
      },
      5_000,
    );

    await clickInPanel('[data-act="mirror"]');
    state = await panelState();
    assert.equal(state.mirror.pressed, 'true');

    // Reload restores the saved framing.
    const reloadedMeta = await openTestPage();
    await waitForPanel();
    const reloadedVideo = track(reloadedMeta, 'video');
    assert.equal(reloadedVideo.settings.width, 480);
    assert.equal(reloadedVideo.settings.height, 480);
    await driver.wait(
      async () =>
        (await driver.executeScript(
          `const host = document.getElementById('webcam-zoom-host');
           return host.shadowRoot.querySelector('.waiting').hidden === true;`,
        )) === true,
      10_000,
    );
    state = await panelState();
    assert.equal(state.zoomText, 'Zoom 1.38×');
    assert.equal(state.aspect.filter((entry) => entry.checked === 'true').map((e) => e.aspect).join(), '1:1');
    assert.equal(state.mirror.pressed, 'true');

    // Reset restores defaults and output size.
    await clickInPanel('[data-act="reset"]');
    await driver.wait(
      async () => {
        const settings = await driver.executeScript(
          'return window.__stream.getVideoTracks()[0].getSettings();',
        );
        return settings.width === 640 && settings.height === 480;
      },
      5_000,
    );
    state = await panelState();
    assert.equal(state.zoomText, 'Zoom 1×');
    assert.equal(state.aspect.filter((entry) => entry.checked === 'true').map((e) => e.aspect).join(), 'source');
    assert.equal(state.mirror.pressed, 'false');
    assert.equal(state.zoomOut.disabled, true);

    // A status message with a foreign origin is ignored.
    await driver.get(`${origin}/no-camera`);
    await waitForPanel();
    const waitingTitle = () =>
      driver.executeScript(
        `return document.getElementById('webcam-zoom-host').shadowRoot.querySelector('.waiting-title').textContent;`,
      );
    await driver.wait(
      async () =>
        (await driver.executeScript(
          `const waiting = document.getElementById('webcam-zoom-host').shadowRoot.querySelector('.waiting');
           return !waiting.hidden && !waiting.classList.contains('warning');`,
        )) === true,
      10_000,
    );
    assert.equal(await waitingTitle(), 'Waiting for the camera…');
    await driver.executeScript(`
      window.dispatchEvent(new MessageEvent('message', {
        data: { 'webcam-zoom': { type: 'status', active: false, rawCameraActive: true } },
        origin: 'https://invalid.example',
      }));
    `);
    assert.equal(await waitingTitle(), 'Waiting for the camera…');
    await openTestPage();
    await waitForPanel();

    // Disabling hides the panel immediately; the next camera request is raw.
    await clickInPanel('[data-act="disable"]');
    await waitForPanelToDisappear();
    assert.equal(
      await driver.executeScript('return window.__stream.getVideoTracks()[0].readyState;'),
      'live',
    );
    const disabledMeta = await openTestPage();
    const disabledVideo = track(disabledMeta, 'video');
    assert.equal(disabledVideo.label, rawVideo.label);
    assert.equal(
      await driver.executeScript("return !document.getElementById('webcam-zoom-host');"),
      true,
    );

    const stored = await readStorage();
    assert.deepEqual({ ...stored[siteKey] }, { enabled: false, panelOpen: true });
    assert.equal(stored['framing:global'].zoom, 1);
    assert.equal(stored['framing:global'].aspect, 'source');
    assert.equal(stored['framing:global'].mirror, false);
  } finally {
    await driver.quit().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
});
