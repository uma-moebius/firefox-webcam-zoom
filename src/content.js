(() => {
  'use strict';

  const {
    GLOBAL_FRAMING_KEY,
    DEFAULT_FRAMING,
    DEFAULT_SITE,
    normalizeFraming,
    normalizeSite,
    resolveFraming,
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
  let saveTimer = null;
  const pendingSaves = new Set();
  let pageStatus = { active: false, rawCameraActive: false };

  const effectiveFraming = () => resolveFraming(site, globalFraming);
  const postToPage = (message) => window.postMessage({ [TAG]: message }, '*');
  const sendConfig = () =>
    postToPage({
      type: 'config',
      config: { enabled: site.enabled, ...effectiveFraming() },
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

  browser.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'get-status') return undefined;
    return Promise.resolve({ active: pageStatus.active, rawCameraActive: pageStatus.rawCameraActive });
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
    const globalChange = changes[GLOBAL_FRAMING_KEY];
    const siteChange = changes[STORAGE_KEY];
    if (!globalChange && !siteChange) return;

    if (globalChange) {
      globalFraming = normalizeFraming(globalChange.newValue);
      pendingSaves.delete(GLOBAL_FRAMING_KEY);
    }
    if (siteChange) {
      site = normalizeSite(siteChange.newValue);
      pendingSaves.delete(STORAGE_KEY);
    }
    if (!pendingSaves.size) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    afterSettingsChange();
  });

  function afterSettingsChange() {
    sendConfig();
    sync();
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!pendingSaves.size) return;

    const keys = Array.from(pendingSaves);
    pendingSaves.clear();
    const payload = {};
    if (keys.includes(GLOBAL_FRAMING_KEY)) payload[GLOBAL_FRAMING_KEY] = globalFraming;
    if (keys.includes(STORAGE_KEY)) payload[STORAGE_KEY] = site;
    browser.storage.local.set(payload).catch((error) => {
      console.warn(`${LOG_PREFIX} failed to save settings`, error);
    });
  }

  function scheduleSave(key) {
    pendingSaves.add(key);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
  }

  function saveNow(key) {
    pendingSaves.add(key);
    flushSave();
  }

  // The panel clamps the crop geometry before calling this. Applying the patch synchronously
  // (via afterSettingsChange -> sync -> panel.update) lets the panel's next pointer event see
  // the updated framing.
  function updateFraming(patch) {
    const next = normalizeFraming({ ...effectiveFraming(), ...patch });
    if (site.framingMode === 'site') {
      site = { ...site, framing: next };
      scheduleSave(STORAGE_KEY);
    } else {
      globalFraming = next;
      scheduleSave(GLOBAL_FRAMING_KEY);
    }
    afterSettingsChange();
  }

  function setFramingMode(mode) {
    if (mode !== 'global' && mode !== 'site') return;
    if (site.framingMode === mode) return;

    if (mode === 'site' && !site.framing) {
      site = { ...site, framingMode: 'site', framing: { ...globalFraming } };
    } else {
      site = { ...site, framingMode: mode };
    }
    afterSettingsChange();
    saveNow(STORAGE_KEY);
  }

  function updateSite(patch, { immediate = false } = {}) {
    site = normalizeSite({ ...site, ...patch });
    afterSettingsChange();
    if (immediate) saveNow(STORAGE_KEY);
    else scheduleSave(STORAGE_KEY);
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
        onFramingCommit: flushSave,
        onScopeChange: setFramingMode,
        onClose: () => updateSite({ panelOpen: false }, { immediate: true }),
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
    panel.update({ framing: effectiveFraming(), mode: site.framingMode });
    panel.setWaitingState(waitingState());
  }

  if (!document.documentElement) {
    document.addEventListener('DOMContentLoaded', sync, { once: true });
  }
  loadSettings();
})();
