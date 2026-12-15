(() => {
  'use strict';

  const {
    MIN_ZOOM,
    MAX_ZOOM,
    GLOBAL_FRAMING_KEY,
    ASPECT_OPTIONS,
    DEFAULT_FRAMING,
    DEFAULT_SITE,
    clamp,
    cropGeometry,
    normalizeFraming,
    normalizeSite,
    resolveFraming,
    storageKey,
  } = globalThis.WebcamZoom;
  const TAG = 'webcam-zoom';
  const LOG_PREFIX = '[Webcam Zoom]';
  const PREVIEW_WIDTH = 320;
  const SAVE_DELAY_MS = 120;
  const STORAGE_KEY = storageKey(location.origin);
  const SOURCE_SELECTOR = 'video[data-webcam-zoom-source]';

  let site = { ...DEFAULT_SITE };
  let globalFraming = { ...DEFAULT_FRAMING };
  let settingsLoaded = false;
  let ui = null;
  let saveTimer = null;
  const pendingSaves = new Set();
  let previewRafId = null;
  let drag = null;
  let sourceAspect = 16 / 9;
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
    if (!ui) requestStatus();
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

  function updateFraming(patch) {
    let next = normalizeFraming({ ...effectiveFraming(), ...patch });
    const geometry = cropGeometry(next, sourceAspect);
    next = { ...next, cx: geometry.cx, cy: geometry.cy };
    if (site.framingMode === 'site') {
      site = { ...site, framing: next };
      scheduleSave(STORAGE_KEY);
    } else {
      globalFraming = next;
      scheduleSave(GLOBAL_FRAMING_KEY);
    }
    afterSettingsChange();
  }

  function commitFraming(patch) {
    updateFraming(patch);
    flushSave();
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

  const PANEL_HTML = `
    <style>
      :host { all: initial; }
      .panel {
        --bg: rgba(24, 24, 27, 0.94);
        --text: #f4f4f5;
        --muted: #a1a1aa;
        --faint: #71717a;
        --border: rgba(255, 255, 255, 0.16);
        --control: rgba(255, 255, 255, 0.06);
        --control-hover: rgba(255, 255, 255, 0.12);
        --icon-hover: rgba(255, 255, 255, 0.1);
        --accent: #38bdf8;
        --warning: #fbbf24;
        --shadow: 0 8px 28px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.08);
        width: 312px;
        padding: 10px 12px 12px;
        border-radius: 12px;
        background: var(--bg);
        color: var(--text);
        font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
        box-shadow: var(--shadow);
        backdrop-filter: blur(8px);
        text-align: left;
        color-scheme: light dark;
      }
      @media (prefers-color-scheme: light) {
        .panel {
          --bg: rgba(255, 255, 255, 0.96);
          --text: #18181b;
          --muted: #52525b;
          --faint: #71717a;
          --border: rgba(0, 0, 0, 0.14);
          --control: rgba(0, 0, 0, 0.04);
          --control-hover: rgba(0, 0, 0, 0.08);
          --icon-hover: rgba(0, 0, 0, 0.07);
          --accent: #0284c7;
          --warning: #b45309;
          --shadow: 0 8px 28px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.08);
        }
      }
      .panel *, .panel *::before, .panel *::after { box-sizing: border-box; }
      .head { display: flex; align-items: center; justify-content: space-between; }
      .title { font-weight: 600; font-size: 13px; letter-spacing: 0.02em; }
      .body { margin-top: 8px; }
      .stage {
        position: relative;
        width: 100%;
        aspect-ratio: 16 / 9;
        background: #000;
        border-radius: 8px;
        overflow: hidden;
        user-select: none;
        touch-action: none;
      }
      .preview { display: block; width: 100%; height: 100%; }
      .crop {
        position: absolute;
        border: 1.5px solid #fff;
        box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.58);
        cursor: move;
        touch-action: none;
      }
      .crop[hidden] { display: none; }
      .handle {
        position: absolute;
        width: 12px;
        height: 12px;
        margin: -6px;
        border-radius: 50%;
        background: #fff;
        box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.35);
        touch-action: none;
      }
      .handle[data-handle="nw"] { left: 0; top: 0; cursor: nwse-resize; }
      .handle[data-handle="ne"] { left: 100%; top: 0; cursor: nesw-resize; }
      .handle[data-handle="sw"] { left: 0; top: 100%; cursor: nesw-resize; }
      .handle[data-handle="se"] { left: 100%; top: 100%; cursor: nwse-resize; }
      .waiting {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 0 16px;
        color: var(--muted);
        font-size: 12px;
        text-align: center;
      }
      .waiting[hidden] { display: none; }
      .waiting-title { font-weight: 600; color: var(--muted); }
      .waiting-detail { font-size: 11px; line-height: 1.4; color: var(--faint); text-align: center; }
      .waiting.warning .waiting-title { color: var(--warning); }
      .waiting.warning .waiting-detail { color: var(--muted); }
      .row { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
      .scope-row { margin-top: 0; margin-bottom: 10px; }
      .scope-switch {
        display: flex;
        flex: 1;
        gap: 2px;
        padding: 2px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--control);
      }
      .scope-btn {
        flex: 1;
        appearance: none;
        border: 0;
        border-radius: 6px;
        padding: 4px 6px;
        background: transparent;
        color: var(--muted);
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }
      .scope-btn:hover { color: var(--text); }
      .scope-btn.on { background: #0284c7; color: #fff; }
      .aspect-switch {
        display: flex;
        flex: 1;
        gap: 2px;
        padding: 2px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--control);
      }
      .aspect-btn {
        flex: 1;
        min-width: 0;
        appearance: none;
        border: 0;
        border-radius: 6px;
        padding: 4px 2px;
        background: transparent;
        color: var(--muted);
        font: inherit;
        font-size: 11px;
        white-space: nowrap;
        cursor: pointer;
      }
      .aspect-btn:hover { color: var(--text); }
      .aspect-btn.on { background: #0284c7; color: #fff; }
      .label { font-size: 12px; color: var(--muted); }
      .range { flex: 1; min-width: 0; accent-color: var(--accent); }
      .value {
        width: 38px;
        text-align: right;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .actions { gap: 8px; }
      .btn {
        flex: 1;
        appearance: none;
        border: 1px solid var(--border);
        background: var(--control);
        color: var(--text);
        border-radius: 7px;
        padding: 6px 8px;
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }
      .btn:hover { background: var(--control-hover); }
      .btn.on { background: #0284c7; border-color: #0ea5e9; color: #fff; }
      .icon-btn {
        appearance: none;
        border: 0;
        background: transparent;
        color: var(--muted);
        width: 22px;
        height: 22px;
        border-radius: 6px;
        cursor: pointer;
        font: 16px/1 system-ui, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .icon-btn:hover { background: var(--icon-hover); color: var(--text); }
      .hint { margin: 8px 0 0; font-size: 11px; line-height: 1.4; color: var(--faint); }
    </style>
    <div class="panel">
      <div class="head">
        <span class="title">Webcam Zoom</span>
        <button type="button" class="icon-btn" data-act="close" title="閉じる" aria-label="閉じる">×</button>
      </div>
      <div class="body">
        <div class="row scope-row">
          <span class="label">画角</span>
          <div class="scope-switch" role="group" aria-label="画角の適用範囲">
            <button type="button" class="scope-btn" data-scope="global" aria-pressed="true" title="全サイト共通の画角を編集">共通</button>
            <button type="button" class="scope-btn" data-scope="site" aria-pressed="false" title="このサイト専用の画角を編集">このサイト</button>
          </div>
        </div>
        <div class="stage">
          <canvas class="preview"></canvas>
          <div class="crop" hidden>
            <span class="handle" data-handle="nw"></span>
            <span class="handle" data-handle="ne"></span>
            <span class="handle" data-handle="sw"></span>
            <span class="handle" data-handle="se"></span>
          </div>
          <div class="waiting"><strong class="waiting-title">カメラの映像を待っています…</strong><span class="waiting-detail">通話でカメラをオンにすると反映されます</span></div>
        </div>
        <div class="row">
          <span class="label">比率</span>
          <div class="aspect-switch" role="group" aria-label="出力比率">
            ${ASPECT_OPTIONS.map(
              (option) =>
                `<button type="button" class="aspect-btn" data-aspect="${option.value}" aria-pressed="false" title="出力比率: ${option.label}">${option.label}</button>`,
            ).join('')}
          </div>
        </div>
        <div class="row">
          <span class="label">ズーム</span>
          <input class="range" type="range" min="${MIN_ZOOM}" max="${MAX_ZOOM}" step="0.01" value="1" aria-label="ズーム">
          <span class="value">1.0×</span>
        </div>
        <div class="row actions">
          <button type="button" class="btn" data-act="mirror" aria-pressed="false">左右反転</button>
          <button type="button" class="btn" data-act="reset" title="現在の画角設定をリセット">リセット</button>
        </div>
        <p class="hint">枠をドラッグで移動、角で拡大縮小、ホイールでズーム</p>
      </div>
    </div>
  `;

  function cropBox() {
    return cropGeometry(effectiveFraming(), sourceAspect);
  }

  function positionCrop() {
    if (!ui) return;
    const box = cropBox();
    ui.crop.style.left = box.left * 100 + '%';
    ui.crop.style.top = box.top * 100 + '%';
    ui.crop.style.width = box.width * 100 + '%';
    ui.crop.style.height = box.height * 100 + '%';
  }

  function sync() {
    const visible = site.enabled && site.panelOpen;
    if (!visible) {
      unmount();
      return;
    }
    if (!ui && !mount()) return;
    if (!ui.host.isConnected) {
      (document.fullscreenElement || document.documentElement).appendChild(ui.host);
    }
    startPreviewLoop();

    const framing = effectiveFraming();
    ui.scopeBtns.forEach((button) => {
      const active = button.dataset.scope === site.framingMode;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    });
    ui.aspectBtns.forEach((button) => {
      const active = button.dataset.aspect === framing.aspect;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    });
    ui.range.value = String(framing.zoom);
    ui.zoomValue.textContent = `${framing.zoom.toFixed(1)}×`;
    ui.mirrorBtn.classList.toggle('on', framing.mirror);
    ui.mirrorBtn.setAttribute('aria-pressed', String(framing.mirror));
    positionCrop();
    updateWaitingStatus();
  }

  function updateWaitingStatus() {
    if (!ui) return;
    const warning = pageStatus.rawCameraActive && !pageStatus.active;
    ui.waiting.classList.toggle('warning', warning);
    ui.waitingTitle.textContent = warning
      ? 'カメラはすでに動作中です'
      : 'カメラの映像を待っています…';
    ui.waitingDetail.textContent = warning
      ? '通話でカメラをOFF→ONすると反映されます'
      : '通話でカメラをオンにすると反映されます';
  }

  function getSource() {
    if (ui.source && ui.source.isConnected && ui.source.matches(SOURCE_SELECTOR)) {
      return ui.source;
    }
    ui.source = document.querySelector(SOURCE_SELECTOR);
    return ui.source;
  }

  function updatePreview() {
    if (!ui || !ui.ctx) return;
    const source = getSource();
    if (!source || source.readyState < 2 || !source.videoWidth || !source.videoHeight) {
      sourceAspect = 16 / 9;
      ui.crop.hidden = true;
      ui.waiting.hidden = false;
      updateWaitingStatus();
      return;
    }
    ui.waiting.hidden = true;
    sourceAspect = source.videoWidth / source.videoHeight;

    const width = PREVIEW_WIDTH;
    const height = Math.max(2, Math.round((width * source.videoHeight) / source.videoWidth));
    if (ui.preview.width !== width || ui.preview.height !== height) {
      ui.preview.width = width;
      ui.preview.height = height;
      ui.stage.style.aspectRatio = `${width} / ${height}`;
    }
    ui.ctx.drawImage(source, 0, 0, width, height);
    ui.crop.hidden = false;
    positionCrop();
  }

  function startPreviewLoop() {
    if (previewRafId !== null) return;
    const frame = () => {
      previewRafId = requestAnimationFrame(frame);
      if (ui) updatePreview();
    };
    previewRafId = requestAnimationFrame(frame);
  }

  function stopPreviewLoop() {
    if (previewRafId !== null) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
  }

  function bindEvents(shadow) {
    ui.range.addEventListener('input', () => {
      updateFraming({ zoom: Number(ui.range.value) });
    });
    ui.range.addEventListener('change', flushSave);

    ui.scopeBtns.forEach((button) => {
      button.addEventListener('click', () => {
        setFramingMode(button.dataset.scope);
      });
    });

    ui.aspectBtns.forEach((button) => {
      button.addEventListener('click', () => {
        commitFraming({ aspect: button.dataset.aspect });
      });
    });

    ui.mirrorBtn.addEventListener('click', () => {
      commitFraming({ mirror: !effectiveFraming().mirror });
    });

    ui.resetBtn.addEventListener('click', () => {
      commitFraming({ ...DEFAULT_FRAMING });
    });

    ui.closeBtn.addEventListener('click', () => {
      updateSite({ panelOpen: false }, { immediate: true });
    });

    ui.stage.addEventListener(
      'wheel',
      (event) => {
        if (ui.crop.hidden) return;
        event.preventDefault();
        const factor = Math.exp(-event.deltaY * 0.0015);
        updateFraming({ zoom: clamp(effectiveFraming().zoom * factor, MIN_ZOOM, MAX_ZOOM) });
      },
      { passive: false },
    );

    ui.crop.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      if (event.target.closest('.handle')) return;
      event.preventDefault();
      event.stopPropagation();
      const box = cropBox();
      drag = {
        mode: 'move',
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        cx: box.cx,
        cy: box.cy,
        stageRect: ui.stage.getBoundingClientRect(),
      };
      ui.crop.setPointerCapture(event.pointerId);
    });

    shadow.querySelectorAll('.handle').forEach((handle) => {
      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const box = cropBox();
        const corner = handle.dataset.handle;
        const signX = corner.includes('e') ? 1 : -1;
        const signY = corner.includes('s') ? 1 : -1;
        drag = {
          mode: 'resize',
          pointerId: event.pointerId,
          anchorX: signX > 0 ? box.left : box.left + box.width,
          anchorY: signY > 0 ? box.top : box.top + box.height,
          k: box.sourceAspect / box.ratio,
          signX,
          signY,
          stageRect: ui.stage.getBoundingClientRect(),
        };
        handle.setPointerCapture(event.pointerId);
      });
    });

    ui.panel.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const rect = drag.stageRect;
      if (!rect.width || !rect.height) return;

      if (drag.mode === 'move') {
        const box = cropBox();
        const cx = drag.cx + (event.clientX - drag.startX) / rect.width;
        const cy = drag.cy + (event.clientY - drag.startY) / rect.height;
        updateFraming({
          cx: clamp(cx, box.width / 2, 1 - box.width / 2),
          cy: clamp(cy, box.height / 2, 1 - box.height / 2),
        });
        return;
      }

      const nx = (event.clientX - rect.left) / rect.width;
      const ny = (event.clientY - rect.top) / rect.height;
      const dx = Math.max(0, (nx - drag.anchorX) * drag.signX);
      const dy = Math.max(0, (ny - drag.anchorY) * drag.signY);
      const k = drag.k;
      const baseWidth = Math.min(1, 1 / k);
      const maxX = drag.signX > 0 ? 1 - drag.anchorX : drag.anchorX;
      const maxY = drag.signY > 0 ? 1 - drag.anchorY : drag.anchorY;
      const minWidth = baseWidth / MAX_ZOOM;
      const maxWidth = Math.max(minWidth, Math.min(baseWidth, maxX, maxY / k));
      const width = clamp(Math.max(dx, dy / k), minWidth, maxWidth);
      updateFraming({
        zoom: baseWidth / width,
        cx: drag.anchorX + (drag.signX * width) / 2,
        cy: drag.anchorY + (drag.signY * width * k) / 2,
      });
    });

    const endDrag = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      drag = null;
      flushSave();
    };
    ui.panel.addEventListener('pointerup', endDrag);
    ui.panel.addEventListener('pointercancel', endDrag);
  }

  function onFullscreenChange() {
    if (!ui) return;
    const parent = document.fullscreenElement || document.documentElement;
    if (parent && ui.host.parentNode !== parent) parent.appendChild(ui.host);
  }

  function mount() {
    if (ui) return true;
    const root = document.documentElement;
    if (!root) return false;

    const host = document.createElement('div');
    host.id = 'webcam-zoom-host';
    host.style.cssText =
      'all: initial; display: block; position: fixed; top: 16px; right: 16px; z-index: 2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = PANEL_HTML;

    const $ = (selector) => shadow.querySelector(selector);
    ui = {
      host,
      panel: $('.panel'),
      closeBtn: $('[data-act="close"]'),
      scopeBtns: Array.from(shadow.querySelectorAll('.scope-btn')),
      aspectBtns: Array.from(shadow.querySelectorAll('.aspect-btn')),
      stage: $('.stage'),
      preview: $('.preview'),
      crop: $('.crop'),
      waiting: $('.waiting'),
      waitingTitle: $('.waiting-title'),
      waitingDetail: $('.waiting-detail'),
      range: $('.range'),
      zoomValue: $('.value'),
      mirrorBtn: $('[data-act="mirror"]'),
      resetBtn: $('[data-act="reset"]'),
      source: null,
    };
    ui.ctx = ui.preview.getContext('2d');
    if (!ui.ctx) {
      ui = null;
      return false;
    }

    root.appendChild(host);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    bindEvents(shadow);
    updateWaitingStatus();
    requestStatus();
    return true;
  }

  function unmount() {
    if (!ui) return;
    stopPreviewLoop();
    drag = null;
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    ui.host.remove();
    ui = null;
  }

  if (!document.documentElement) {
    document.addEventListener('DOMContentLoaded', sync, { once: true });
  }
  loadSettings();
})();
