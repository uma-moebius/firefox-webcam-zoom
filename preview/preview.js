(async () => {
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
  const LOG_PREFIX = '[Webcam Zoom]';
  const SAVE_DELAY_MS = 120;
  const WAITING_DEFAULT = Object.freeze({
    title: 'カメラの映像を待っています…',
    detail: '通話でカメラをオンにすると反映されます',
    warning: false,
  });
  const WAITING_STARTING = Object.freeze({
    title: 'カメラを開始しています…',
    detail: 'ブラウザの確認でカメラを許可してください',
    warning: false,
  });
  const WAITING_ERROR = Object.freeze({
    title: 'カメラを開始できませんでした',
    detail: '下のボタンから再試行してください',
    warning: true,
  });
  const OFFSCREEN_STYLE =
    'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';

  const mountEl = document.getElementById('panel-mount');
  const siteLabelEl = document.getElementById('site-label');
  const siteOriginEl = document.getElementById('site-origin');
  const statusEl = document.getElementById('preview-status');
  const retryBtn = document.getElementById('retry-camera');

  function showStatus(message) {
    statusEl.textContent = message;
    statusEl.classList.add('warning');
    statusEl.hidden = false;
  }

  function hideStatus() {
    statusEl.textContent = '';
    statusEl.classList.remove('warning');
    statusEl.hidden = true;
  }

  let targetOrigin = null;
  try {
    const raw = new URLSearchParams(location.search).get('origin');
    if (raw) {
      const url = new URL(raw);
      if (url.protocol === 'http:' || url.protocol === 'https:') targetOrigin = url.origin;
    }
  } catch (error) {
    // invalid URL
  }

  if (!targetOrigin) {
    mountEl.hidden = true;
    retryBtn.hidden = true;
    siteLabelEl.hidden = true;
    showStatus('サイトが指定されていません。通話サイトのツールバーアイコンから開いてください。');
    return;
  }

  siteOriginEl.textContent = targetOrigin;
  siteLabelEl.hidden = false;

  const SITE_KEY = storageKey(targetOrigin);
  const effectiveFraming = () => resolveFraming(site, globalFraming);

  let site = { ...DEFAULT_SITE };
  let globalFraming = { ...DEFAULT_FRAMING };
  let panel = null;
  let saveTimer = null;
  const pendingSaves = new Set();
  let sourceVideo = null;
  let cameraStream = null;
  let cameraGeneration = 0;

  function refreshPanel() {
    if (panel) panel.update({ framing: effectiveFraming(), mode: site.framingMode });
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!pendingSaves.size) return;

    const keys = Array.from(pendingSaves);
    pendingSaves.clear();
    const payload = {};
    if (keys.includes(GLOBAL_FRAMING_KEY)) payload[GLOBAL_FRAMING_KEY] = globalFraming;
    if (keys.includes(SITE_KEY)) payload[SITE_KEY] = site;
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
  // (via refreshPanel -> panel.update) lets the panel's next pointer event see the new framing.
  function updateFraming(patch) {
    const next = normalizeFraming({ ...effectiveFraming(), ...patch });
    if (site.framingMode === 'site') {
      site = { ...site, framing: next };
      scheduleSave(SITE_KEY);
    } else {
      globalFraming = next;
      scheduleSave(GLOBAL_FRAMING_KEY);
    }
    refreshPanel();
  }

  function setFramingMode(mode) {
    if (mode !== 'global' && mode !== 'site') return;
    if (site.framingMode === mode) return;

    if (mode === 'site' && !site.framing) {
      site = { ...site, framingMode: 'site', framing: { ...globalFraming } };
    } else {
      site = { ...site, framingMode: mode };
    }
    refreshPanel();
    saveNow(SITE_KEY);
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const globalChange = changes[GLOBAL_FRAMING_KEY];
    const siteChange = changes[SITE_KEY];
    if (!globalChange && !siteChange) return;

    if (globalChange) {
      globalFraming = normalizeFraming(globalChange.newValue);
      pendingSaves.delete(GLOBAL_FRAMING_KEY);
    }
    if (siteChange) {
      site = normalizeSite(siteChange.newValue);
      pendingSaves.delete(SITE_KEY);
    }
    if (!pendingSaves.size) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    refreshPanel();
  });

  function mountPanel() {
    if (panel) return;
    const created = createPanel({
      variant: 'inline',
      container: mountEl,
      previewWidth: 560,
      getSource: () => sourceVideo,
      onFramingChange: updateFraming,
      onFramingCommit: flushSave,
      onScopeChange: setFramingMode,
      onClose: () => window.close(),
    });
    if (!created.show()) {
      created.destroy();
      showStatus('パネルを表示できませんでした。ページを再読み込みしてください。');
      return false;
    }
    panel = created;
    panel.update({ framing: effectiveFraming(), mode: site.framingMode });
    panel.setWaitingState({ ...WAITING_DEFAULT });
    return true;
  }

  async function loadSettings() {
    try {
      const stored = await browser.storage.local.get([GLOBAL_FRAMING_KEY, SITE_KEY]);
      globalFraming = normalizeFraming(stored[GLOBAL_FRAMING_KEY]);
      site = normalizeSite(stored[SITE_KEY]);
    } catch (error) {
      console.warn(`${LOG_PREFIX} failed to load settings`, error);
    }
    mountPanel();
  }

  function cameraErrorMessage(name) {
    switch (name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return 'カメラの使用が許可されていません。ブラウザの許可設定を確認して再試行してください。';
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'カメラが見つかりません。接続を確認してください。';
      case 'NotReadableError':
      case 'AbortError':
        return 'カメラを使用できません。他の通話やアプリがカメラを使用中の場合は、終了してから再試行してください。';
      default:
        return `カメラを開始できませんでした（${name || 'エラー'}）。`;
    }
  }

  function stopTracks(stream) {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch (error) {
        // already stopped
      }
    }
  }

  function stopCamera() {
    cameraGeneration++;
    stopTracks(cameraStream);
    cameraStream = null;
    if (sourceVideo) {
      try {
        sourceVideo.pause();
      } catch (error) {
        // ignore
      }
      sourceVideo.srcObject = null;
    }
  }

  function handleCameraError(error) {
    const name = error && typeof error.name === 'string' ? error.name : '';
    stopTracks(cameraStream);
    cameraStream = null;
    if (sourceVideo) sourceVideo.srcObject = null;
    showStatus(cameraErrorMessage(name));
    retryBtn.hidden = false;
    if (panel) panel.setWaitingState({ ...WAITING_ERROR });
  }

  async function startCamera() {
    stopCamera();
    const generation = ++cameraGeneration;
    retryBtn.hidden = true;
    hideStatus();
    if (panel) panel.setWaitingState({ ...WAITING_STARTING });
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      handleCameraError({ name: 'NotSupportedError' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (generation !== cameraGeneration) {
        stopTracks(stream);
        return;
      }
      cameraStream = stream;
      sourceVideo.srcObject = stream;
      await sourceVideo.play().catch(() => {});
      if (generation !== cameraGeneration) return;
      hideStatus();
      retryBtn.hidden = true;
      if (panel) panel.setWaitingState({ ...WAITING_DEFAULT });
    } catch (error) {
      if (generation !== cameraGeneration) return;
      handleCameraError(error);
    }
  }

  sourceVideo = document.createElement('video');
  sourceVideo.muted = true;
  sourceVideo.playsInline = true;
  sourceVideo.autoplay = true;
  sourceVideo.setAttribute('aria-hidden', 'true');
  sourceVideo.style.cssText = OFFSCREEN_STYLE;
  document.body.appendChild(sourceVideo);

  window.addEventListener('pagehide', stopCamera);
  retryBtn.addEventListener('click', () => {
    startCamera();
  });

  await loadSettings();
  if (panel) startCamera();
})();
