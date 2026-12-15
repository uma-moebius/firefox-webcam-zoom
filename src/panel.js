(() => {
  'use strict';

  const {
    MIN_ZOOM,
    MAX_ZOOM,
    ASPECT_OPTIONS,
    DEFAULT_FRAMING,
    clamp,
    normalizeFraming,
    cropGeometry,
  } = globalThis.WebcamZoom;

  const PREVIEW_WIDTH = 320;
  const FLOATING_HOST_STYLE =
    'all: initial; display: block; position: fixed; top: 16px; right: 16px; z-index: 2147483647;';
  const INLINE_HOST_STYLE = 'all: initial; display: block;';
  const DEFAULT_WAITING = Object.freeze({
    title: 'カメラの映像を待っています…',
    detail: '通話でカメラをオンにすると反映されます',
    warning: false,
  });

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
      .panel.inline {
        box-sizing: border-box;
        width: 100%;
        max-width: none;
        padding: 16px 18px 18px;
        border-radius: 14px;
      }
      .panel.inline .title { font-size: 15px; }
      .panel.inline .stage { border-radius: 10px; }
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

  // Callbacks fire synchronously. Callers must apply the patch and call update() inside
  // onFramingChange so the next pointer event reads the updated framing.
  function createPanel(options = {}) {
    const variant = options.variant === 'inline' ? 'inline' : 'floating';
    const container = options.container || null;
    const previewWidth =
      typeof options.previewWidth === 'number' &&
      Number.isFinite(options.previewWidth) &&
      options.previewWidth > 0
        ? Math.round(options.previewWidth)
        : PREVIEW_WIDTH;
    const getSource = typeof options.getSource === 'function' ? options.getSource : () => null;
    const onFramingChange =
      typeof options.onFramingChange === 'function' ? options.onFramingChange : () => {};
    const onFramingCommit =
      typeof options.onFramingCommit === 'function' ? options.onFramingCommit : () => {};
    const onScopeChange =
      typeof options.onScopeChange === 'function' ? options.onScopeChange : () => {};
    const onClose = typeof options.onClose === 'function' ? options.onClose : () => {};

    let framing = { ...DEFAULT_FRAMING };
    let mode = 'global';
    let waiting = { ...DEFAULT_WAITING };
    let dom = null;
    let sourceAspect = 16 / 9;
    let rafId = null;
    let drag = null;
    let fullscreenListening = false;

    function liveSourceAspect() {
      const source = getSource();
      let aspect = 16 / 9;
      if (source && source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0) {
        aspect = source.videoWidth / source.videoHeight;
      }
      sourceAspect = aspect;
      return aspect;
    }

    function centerPatch(patch) {
      const geometry = cropGeometry({ ...framing, ...patch }, liveSourceAspect());
      return { ...patch, cx: geometry.cx, cy: geometry.cy };
    }

    function positionCrop() {
      if (!dom) return;
      const box = cropGeometry(framing, sourceAspect);
      dom.crop.style.left = box.left * 100 + '%';
      dom.crop.style.top = box.top * 100 + '%';
      dom.crop.style.width = box.width * 100 + '%';
      dom.crop.style.height = box.height * 100 + '%';
    }

    function applyWaiting() {
      if (!dom) return;
      dom.waiting.classList.toggle('warning', waiting.warning);
      dom.waitingTitle.textContent = waiting.title;
      dom.waitingDetail.textContent = waiting.detail;
    }

    function render() {
      if (!dom) return;
      dom.scopeBtns.forEach((button) => {
        const active = button.dataset.scope === mode;
        button.classList.toggle('on', active);
        button.setAttribute('aria-pressed', String(active));
      });
      dom.aspectBtns.forEach((button) => {
        const active = button.dataset.aspect === framing.aspect;
        button.classList.toggle('on', active);
        button.setAttribute('aria-pressed', String(active));
      });
      dom.range.value = String(framing.zoom);
      dom.zoomValue.textContent = `${framing.zoom.toFixed(1)}×`;
      dom.mirrorBtn.classList.toggle('on', framing.mirror);
      dom.mirrorBtn.setAttribute('aria-pressed', String(framing.mirror));
      positionCrop();
      applyWaiting();
    }

    function updatePreview() {
      if (!dom || !dom.ctx) return;
      const source = getSource();
      if (!source || source.readyState < 2 || !source.videoWidth || !source.videoHeight) {
        sourceAspect = 16 / 9;
        dom.crop.hidden = true;
        dom.waiting.hidden = false;
        applyWaiting();
        return;
      }
      dom.waiting.hidden = true;
      sourceAspect = source.videoWidth / source.videoHeight;

      const width = previewWidth;
      const height = Math.max(2, Math.round((width * source.videoHeight) / source.videoWidth));
      if (dom.preview.width !== width || dom.preview.height !== height) {
        dom.preview.width = width;
        dom.preview.height = height;
        dom.stage.style.aspectRatio = `${width} / ${height}`;
      }
      dom.ctx.drawImage(source, 0, 0, width, height);
      dom.crop.hidden = false;
      positionCrop();
    }

    function startPreviewLoop() {
      if (rafId !== null) return;
      const frame = () => {
        rafId = requestAnimationFrame(frame);
        updatePreview();
      };
      rafId = requestAnimationFrame(frame);
    }

    function stopPreviewLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function bindEvents(shadow) {
      dom.range.addEventListener('input', () => {
        const zoom = clamp(Number(dom.range.value), MIN_ZOOM, MAX_ZOOM);
        onFramingChange(centerPatch({ zoom }));
      });
      dom.range.addEventListener('change', () => onFramingCommit());

      dom.scopeBtns.forEach((button) => {
        button.addEventListener('click', () => {
          onScopeChange(button.dataset.scope);
        });
      });

      dom.aspectBtns.forEach((button) => {
        button.addEventListener('click', () => {
          onFramingChange(centerPatch({ aspect: button.dataset.aspect }));
          onFramingCommit();
        });
      });

      dom.mirrorBtn.addEventListener('click', () => {
        onFramingChange({ mirror: !framing.mirror });
        onFramingCommit();
      });

      dom.resetBtn.addEventListener('click', () => {
        onFramingChange({ ...DEFAULT_FRAMING });
        onFramingCommit();
      });

      dom.closeBtn.addEventListener('click', () => onClose());

      dom.stage.addEventListener(
        'wheel',
        (event) => {
          if (dom.crop.hidden) return;
          event.preventDefault();
          const factor = Math.exp(-event.deltaY * 0.0015);
          const zoom = clamp(framing.zoom * factor, MIN_ZOOM, MAX_ZOOM);
          onFramingChange(centerPatch({ zoom }));
        },
        { passive: false },
      );

      dom.crop.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        if (event.target.closest('.handle')) return;
        event.preventDefault();
        event.stopPropagation();
        const box = cropGeometry(framing, sourceAspect);
        drag = {
          mode: 'move',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          cx: box.cx,
          cy: box.cy,
          stageRect: dom.stage.getBoundingClientRect(),
        };
        dom.crop.setPointerCapture(event.pointerId);
      });

      shadow.querySelectorAll('.handle').forEach((handle) => {
        handle.addEventListener('pointerdown', (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          const box = cropGeometry(framing, sourceAspect);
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
            stageRect: dom.stage.getBoundingClientRect(),
          };
          handle.setPointerCapture(event.pointerId);
        });
      });

      dom.panel.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const rect = drag.stageRect;
        if (!rect.width || !rect.height) return;

        if (drag.mode === 'move') {
          const box = cropGeometry(framing, sourceAspect);
          const cx = drag.cx + (event.clientX - drag.startX) / rect.width;
          const cy = drag.cy + (event.clientY - drag.startY) / rect.height;
          onFramingChange({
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
        onFramingChange({
          zoom: baseWidth / width,
          cx: drag.anchorX + (drag.signX * width) / 2,
          cy: drag.anchorY + (drag.signY * width * k) / 2,
        });
      });

      const endDrag = (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag = null;
        onFramingCommit();
      };
      dom.panel.addEventListener('pointerup', endDrag);
      dom.panel.addEventListener('pointercancel', endDrag);
    }

    function onFullscreenChange() {
      if (!dom || variant !== 'floating') return;
      const parent = document.fullscreenElement || document.documentElement;
      if (parent && dom.host.parentNode !== parent) parent.appendChild(dom.host);
    }

    function attachHost() {
      if (variant === 'inline') {
        if (!container) return false;
        if (dom.host.parentNode !== container) container.appendChild(dom.host);
        return true;
      }
      const root = document.documentElement;
      if (!root) return false;
      if (!dom.host.isConnected) {
        (document.fullscreenElement || root).appendChild(dom.host);
      }
      return true;
    }

    function mountDom() {
      if (dom) return true;
      if (variant === 'inline' && !container) return false;
      if (variant === 'floating' && !document.documentElement) return false;

      const host = document.createElement('div');
      if (variant === 'floating') {
        host.id = 'webcam-zoom-host';
        host.style.cssText = FLOATING_HOST_STYLE;
      } else {
        host.style.cssText = INLINE_HOST_STYLE;
      }
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = PANEL_HTML;

      const $ = (selector) => shadow.querySelector(selector);
      const panelEl = $('.panel');
      if (variant === 'inline') panelEl.classList.add('inline');
      const preview = $('.preview');
      const ctx = preview.getContext('2d');
      if (!ctx) return false;

      dom = {
        host,
        panel: panelEl,
        closeBtn: $('[data-act="close"]'),
        scopeBtns: Array.from(shadow.querySelectorAll('.scope-btn')),
        aspectBtns: Array.from(shadow.querySelectorAll('.aspect-btn')),
        stage: $('.stage'),
        preview,
        ctx,
        crop: $('.crop'),
        waiting: $('.waiting'),
        waitingTitle: $('.waiting-title'),
        waitingDetail: $('.waiting-detail'),
        range: $('.range'),
        zoomValue: $('.value'),
        mirrorBtn: $('[data-act="mirror"]'),
        resetBtn: $('[data-act="reset"]'),
      };
      bindEvents(shadow);
      return true;
    }

    function show() {
      if (!mountDom()) return false;
      if (!attachHost()) return false;
      if (variant === 'floating' && !fullscreenListening) {
        document.addEventListener('fullscreenchange', onFullscreenChange);
        fullscreenListening = true;
      }
      render();
      startPreviewLoop();
      return true;
    }

    function update(next) {
      if (next && typeof next === 'object') {
        if (next.framing !== undefined) framing = normalizeFraming(next.framing);
        if (next.mode === 'global' || next.mode === 'site') mode = next.mode;
      }
      render();
    }

    function setWaitingState(next) {
      const src = next && typeof next === 'object' ? next : {};
      waiting = {
        title: typeof src.title === 'string' ? src.title : DEFAULT_WAITING.title,
        detail: typeof src.detail === 'string' ? src.detail : DEFAULT_WAITING.detail,
        warning: !!src.warning,
      };
      applyWaiting();
    }

    function destroy() {
      stopPreviewLoop();
      drag = null;
      if (fullscreenListening) {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
        fullscreenListening = false;
      }
      if (dom) {
        dom.host.remove();
        dom = null;
      }
    }

    return { show, update, setWaitingState, destroy };
  }

  globalThis.WebcamZoomPanel = Object.freeze({ createPanel });
})();
