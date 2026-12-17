(() => {
  'use strict';

  const {
    GLOBAL_FRAMING_KEY,
    DEFAULT_FRAMING,
    DEFAULT_SITE,
    normalizeFraming,
    normalizeSite,
    storageKey,
  } = globalThis.WebcamZoom;
  const { createPanel } = globalThis.WebcamZoomPanel;
  const TAG = 'webcam-zoom';
  const LOG_PREFIX = '[Webcam Zoom]';
  const SAVE_DELAY_MS = 120;
  const STORAGE_KEY = storageKey(location.origin);
  const SOURCE_SELECTOR = 'video[data-webcam-zoom-source]';
  const WAITING_DEFAULT = Object.freeze({
    title: 'カメラの映像を待っています…',
    detail: '通話でカメラをオンにすると反映されます',
    warning: false,
  });

  let site = { ...DEFAULT_SITE };
  let globalFraming = { ...DEFAULT_FRAMING };
  let settingsLoaded = false;
  let panel = null;
  let framingSaveTimer = null;
  let framingDirty = false;
  const ownFramingWrites = new Set();
  const ownSiteWrites = new Set();
  let pageStatus = { active: false, rawCameraActive: false };

  const postToPage = (message) => window.postMessage({ [TAG]: message }, '*');
  const sendConfig = () =>
    postToPage({
      type: 'config',
      config: { enabled: site.enabled, ...globalFraming },
    });
  const requestStatus = () => postToPage({ type: 'status-request' });

  window.addEventListener('message', (event) => {
    const message = event.data && event.data[TAG];
    if (!message || typeof message !== 'object') return;
    if (message.type === 'need-config' && settingsLoaded) {
      sendConfig();
    } else if (message.type === 'status') {
      if (typeof message.active !== 'boolean' || typeof message.rawCameraActive !== 'boolean') {
        return;
      }
      pageStatus = { active: message.active, rawCameraActive: message.rawCameraActive };
      updateWaitingStatus();
    }
  });

  async function loadSettings() {
    try {
      const stored = await browser.storage.local.get([GLOBAL_FRAMING_KEY, STORAGE_KEY]);
      globalFraming = normalizeFraming(stored[GLOBAL_FRAMING_KEY]);
      site = normalizeSite(stored[STORAGE_KEY]);
    } catch (error) {
      console.warn(`${LOG_PREFIX} failed to load settings`, error);
    }
    settingsLoaded = true;
    afterSettingsChange();
    if (!panel) requestStatus();
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let changed = false;

    const globalChange = changes[GLOBAL_FRAMING_KEY];
    if (globalChange) {
      const next = normalizeFraming(globalChange.newValue);
      const isOwnWrite = ownFramingWrites.delete(JSON.stringify(next));
      if (!isOwnWrite) {
        clearTimeout(framingSaveTimer);
        framingSaveTimer = null;
        framingDirty = false;
        globalFraming = next;
        changed = true;
      }
    }

    const siteChange = changes[STORAGE_KEY];
    if (siteChange) {
      const next = normalizeSite(siteChange.newValue);
      const isOwnWrite = ownSiteWrites.delete(JSON.stringify(next));
      if (!isOwnWrite) {
        site = next;
        changed = true;
      }
    }

    if (changed) afterSettingsChange();
  });

  function afterSettingsChange() {
    sendConfig();
    sync();
  }

  function writeFraming() {
    clearTimeout(framingSaveTimer);
    framingSaveTimer = null;
    if (!framingDirty) return;
    framingDirty = false;
    const value = globalFraming;
    const serialized = JSON.stringify(value);
    ownFramingWrites.add(serialized);
    browser.storage.local.set({ [GLOBAL_FRAMING_KEY]: value }).catch((error) => {
      ownFramingWrites.delete(serialized);
      console.warn(`${LOG_PREFIX} failed to save framing`, error);
    });
  }

  function scheduleFramingSave() {
    framingDirty = true;
    clearTimeout(framingSaveTimer);
    framingSaveTimer = setTimeout(writeFraming, SAVE_DELAY_MS);
  }

  function writeSite() {
    const value = site;
    const serialized = JSON.stringify(value);
    ownSiteWrites.add(serialized);
    browser.storage.local.set({ [STORAGE_KEY]: value }).catch((error) => {
      ownSiteWrites.delete(serialized);
      console.warn(`${LOG_PREFIX} failed to save site`, error);
    });
  }

  // The panel clamps the crop geometry before calling this. Applying the patch synchronously
  // (via afterSettingsChange -> sync -> panel.update) lets the panel's next pointer event see
  // the updated framing.
  function updateFraming(patch) {
    globalFraming = normalizeFraming({ ...globalFraming, ...patch });
    scheduleFramingSave();
    afterSettingsChange();
  }

  function updateSite(patch) {
    site = normalizeSite({ ...site, ...patch });
    afterSettingsChange();
    writeSite();
  }

  function waitingState() {
    if (pageStatus.rawCameraActive && !pageStatus.active) {
      return {
        title: 'カメラはすでに動作中です',
        detail: '通話でカメラをOFF→ONすると反映されます',
        warning: true,
      };
    }
    return { ...WAITING_DEFAULT };
  }

  function updateWaitingStatus() {
    if (panel) panel.setWaitingState(waitingState());
  }

  function sync() {
    const visible = site.enabled && site.panelOpen;
    if (!visible) {
      if (panel) {
        panel.destroy();
        panel = null;
      }
      return;
    }
    if (!panel) {
      const created = createPanel({
        getSource: () => document.querySelector(SOURCE_SELECTOR),
        onFramingChange: updateFraming,
        onFramingCommit: writeFraming,
        onClose: () => updateSite({ panelOpen: false }),
        onDisable: () => updateSite({ enabled: false }),
      });
      if (!created.show()) {
        created.destroy();
        return;
      }
      panel = created;
      requestStatus();
    } else if (!panel.show()) {
      return;
    }
    panel.update({ framing: globalFraming });
    panel.setWaitingState(waitingState());
  }

  if (!document.documentElement) {
    document.addEventListener('DOMContentLoaded', sync, { once: true });
  }
  loadSettings();
})();
