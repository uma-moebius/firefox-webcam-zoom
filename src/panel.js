(() => {
  'use strict';

  const {
    MIN_ZOOM,
    MAX_ZOOM,
    ASPECT_OPTIONS,
    DEFAULT_FRAMING,
    DEFAULT_SOURCE_ASPECT,
    clamp,
    normalizeFraming,
    cropGeometry,
  } = globalThis.WebcamZoom;

  const t = (key, substitutions) => browser.i18n.getMessage(key, substitutions) || key;

  const PREVIEW_WIDTH = 320;
  const MOTION_MS = 180;
  const ZOOM_STEP_CLEAR_MS = 240;
  const ZOOM_SEGMENTS = 10;
  const ZOOM_RATIO = MAX_ZOOM / MIN_ZOOM;
  const ZOOM_LOG_RATIO = Math.log(ZOOM_RATIO);
  const zoomToProgress = (zoom) => Math.log(zoom / MIN_ZOOM) / ZOOM_LOG_RATIO;
  const ZOOM_SEGMENTS_HTML = '<span></span>'.repeat(ZOOM_SEGMENTS);
  const ASPECT_ICONS = Object.freeze({
    source: '<rect x="3.5" y="5.5" width="17" height="13" rx="2" stroke-dasharray="3 2.5" />',
    '16:9': '<rect x="2.5" y="7" width="19" height="10.5" rx="2" />',
    '4:3': '<rect x="4" y="6" width="16" height="12" rx="2" />',
    '1:1': '<rect x="6" y="6" width="12" height="12" rx="2" />',
    '9:16': '<rect x="7.5" y="4" width="9" height="16" rx="2" />',
  });
  const ASPECT_BUTTONS_HTML = ASPECT_OPTIONS.map((option) => {
    const icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${
      ASPECT_ICONS[option.value] || ASPECT_ICONS.source
    }</svg>`;
    const label = t('aspectTitle', [t(option.labelKey)]);
    return `<button type="button" class="aspect-btn" role="radio" aria-checked="false" tabindex="-1" data-aspect="${option.value}" title="${label}" aria-label="${label}">${icon}</button>`;
  }).join('');
  const FLOATING_HOST_STYLE =
    'all: initial; display: block; position: fixed; top: 16px; right: 16px; z-index: 2147483647;';
  const DEFAULT_WAITING = Object.freeze({
    title: t('waitingDefaultTitle'),
    detail: t('waitingDefaultDetail'),
    warning: false,
  });
  const RAW_CAMERA_WAITING = Object.freeze({
    title: t('waitingWarningTitle'),
    detail: t('waitingWarningDetail'),
    warning: true,
  });

  const PANEL_HTML = `
    <style>
      :host { all: initial; }
      .panel {
        --surface: rgba(24, 24, 27, 0.94);
        --surface-control: rgba(255, 255, 255, 0.06);
        --surface-hover: rgba(255, 255, 255, 0.12);
        --text: #f4f4f5;
        --text-muted: #a1a1aa;
        --border: rgba(255, 255, 255, 0.16);
        --accent: #2563eb;
        --accent-strong: #2563eb;
        --accent-border: #3b82f6;
        --on-accent: #ffffff;
        --range-off: rgba(255, 255, 255, 0.2);
        --stage-text: #f4f4f5;
        --stage-text-muted: #a1a1aa;
        --stage-warning: #fbbf24;
        --shadow: 0 8px 28px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.08);
        --radius-sm: 6px;
        --radius-md: 8px;
        --radius-lg: 12px;
        --radius-pill: 999px;
        --control-h: 30px;
        --icon-size: 16px;
        --transition: 120ms ease;
        box-sizing: border-box;
        width: 336px;
        padding: 12px;
        border-radius: var(--radius-lg);
        background: var(--surface);
        color: var(--text);
        font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
        box-shadow: var(--shadow);
        backdrop-filter: blur(8px);
        text-align: left;
        color-scheme: light dark;
      }
      @media (prefers-color-scheme: light) {
        .panel {
          --surface: rgba(255, 255, 255, 0.96);
          --surface-control: rgba(0, 0, 0, 0.04);
          --surface-hover: rgba(0, 0, 0, 0.08);
          --text: #18181b;
          --text-muted: #52525b;
          --border: rgba(0, 0, 0, 0.14);
          --accent: #2563eb;
          --accent-strong: #2563eb;
          --accent-border: #3b82f6;
          --on-accent: #ffffff;
          --range-off: rgba(0, 0, 0, 0.16);
          --shadow: 0 8px 28px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.08);
        }
      }
      .panel *, .panel *::before, .panel *::after { box-sizing: border-box; }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        margin: -1px;
        padding: 0;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      .body { margin-top: 0; }
      .stage {
        position: relative;
        width: 100%;
        aspect-ratio: 16 / 9;
        background: #000;
        border-radius: var(--radius-md);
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
      /* Invisible hit areas for dragging the crop corners */
      .corner-hit {
        position: absolute;
        width: 18px;
        height: 18px;
        margin: -9px;
        background: transparent;
        touch-action: none;
      }
      .corner-hit[data-handle="nw"] { left: 0; top: 0; cursor: nwse-resize; }
      .corner-hit[data-handle="ne"] { left: 100%; top: 0; cursor: nesw-resize; }
      .corner-hit[data-handle="sw"] { left: 0; top: 100%; cursor: nesw-resize; }
      .corner-hit[data-handle="se"] { left: 100%; top: 100%; cursor: nwse-resize; }
      .waiting {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 0 16px;
        color: var(--stage-text-muted);
        font-size: 12px;
        text-align: center;
      }
      .waiting[hidden] { display: none; }
      .waiting-title { font-weight: 600; color: var(--stage-text); }
      .waiting-detail { font-size: 11px; line-height: 1.4; color: var(--stage-text-muted); text-align: center; }
      .waiting.warning .waiting-title { color: var(--stage-warning); }
      .waiting.warning .waiting-detail { color: var(--stage-text-muted); }
      .row { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
      .zoom {
        position: relative;
        display: flex;
        align-items: center;
        gap: 6px;
        height: 36px;
        margin-top: 10px;
        padding: 0 4px;
        border: 1px solid var(--border);
        border-radius: var(--radius-pill);
        background: var(--surface-control);
      }
      .zoom-btn {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: transparent;
        color: var(--text-muted);
        cursor: pointer;
        transition: background-color var(--transition), color var(--transition), opacity var(--transition);
      }
      .zoom-btn svg { display: block; width: var(--icon-size); height: var(--icon-size); }
      .zoom-btn:hover:not(:disabled) { background: var(--surface-hover); color: var(--text); }
      .zoom-btn:active:not(:disabled) { opacity: 0.8; }
      .zoom-btn:disabled { opacity: 0.35; cursor: default; }
      .zoom-btn:focus-visible,
      .aspect-btn:focus-visible,
      .btn:focus-visible,
      .disable-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .segments { position: relative; flex: 1; height: 8px; }
      .segments-base, .segments-fill {
        position: absolute;
        inset: 0;
        display: flex;
        gap: 4px;
      }
      .segments span { flex: 1; border-radius: 4px; background: var(--range-off); }
      .segments-fill { clip-path: inset(0 calc(100% - var(--zoom-progress, 0%)) 0 0); }
      .zoom.stepping .segments-fill {
        transition: clip-path ${MOTION_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .segments-fill span { background: var(--accent); }
      @media (prefers-reduced-motion: reduce) {
        .zoom.stepping .segments-fill { transition: none; }
        .aspect-indicator { transition: none; }
        .zoom-btn, .aspect-btn, .btn, .disable-btn { transition: none; }
      }
      .toolbar { justify-content: space-between; }
      .aspect-group {
        position: relative;
        display: flex;
        flex: 1;
        gap: 2px;
        height: var(--control-h);
        padding: 2px;
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        background: var(--surface-control);
      }
      .aspect-indicator {
        position: absolute;
        top: 2px;
        left: 0;
        height: 24px;
        border-radius: var(--radius-sm);
        background: var(--accent-strong);
        pointer-events: none;
        transition: transform ${MOTION_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .aspect-btn {
        position: relative;
        z-index: 1;
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 24px;
        padding: 0;
        appearance: none;
        border: 0;
        border-radius: var(--radius-sm);
        background: transparent;
        color: var(--text-muted);
        cursor: pointer;
        transition: background-color var(--transition), color ${MOTION_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity var(--transition);
      }
      .aspect-btn svg { display: block; width: var(--icon-size); height: var(--icon-size); }
      .aspect-btn:hover { background: var(--surface-hover); color: var(--text); }
      .aspect-btn:active { opacity: 0.8; }
      .aspect-btn.on {
        background: transparent;
        color: var(--on-accent);
      }
      .aspect-btn.on:hover { background: transparent; color: var(--on-accent); }
      .actions { display: flex; gap: 6px; }
      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: var(--control-h);
        padding: 0;
        appearance: none;
        border: 1px solid var(--border);
        background: var(--surface-control);
        color: var(--text);
        border-radius: var(--radius-sm);
        cursor: pointer;
        transition: background-color var(--transition), color var(--transition), border-color var(--transition), opacity var(--transition);
      }
      .btn svg { display: block; width: var(--icon-size); height: var(--icon-size); }
      .btn:hover { background: var(--surface-hover); }
      .btn:active { opacity: 0.8; }
      .btn.on {
        background: var(--accent-strong);
        border-color: var(--accent-border);
        color: var(--on-accent);
      }
      .footer {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--border);
      }
      .disable-btn {
        display: block;
        width: 100%;
        margin-top: 0;
        padding: 6px 8px;
        appearance: none;
        border: 0;
        border-radius: var(--radius-sm);
        background: transparent;
        color: var(--text-muted);
        font: inherit;
        font-size: 12px;
        cursor: pointer;
        transition: background-color var(--transition), color var(--transition), opacity var(--transition);
      }
      .disable-btn:hover { background: var(--surface-control); color: var(--text); }
      .disable-btn:active { opacity: 0.8; }
    </style>
    <div class="panel" role="region" aria-label="${t('panelRegionLabel')}">
      <div class="body">
        <div class="stage">
          <canvas class="preview"></canvas>
          <div class="crop" hidden>
            <span class="corner-hit" data-handle="nw"></span>
            <span class="corner-hit" data-handle="ne"></span>
            <span class="corner-hit" data-handle="sw"></span>
            <span class="corner-hit" data-handle="se"></span>
          </div>
          <div class="waiting"><strong class="waiting-title">${t('waitingDefaultTitle')}</strong><span class="waiting-detail">${t('waitingDefaultDetail')}</span></div>
        </div>
        <div class="zoom">
          <button type="button" class="zoom-btn" data-act="zoom-out" title="${t('zoomOut')}" aria-label="${t('zoomOut')}" aria-describedby="zoom-value">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
          <div class="segments">
            <div class="segments-base" aria-hidden="true">${ZOOM_SEGMENTS_HTML}</div>
            <div class="segments-fill" aria-hidden="true">${ZOOM_SEGMENTS_HTML}</div>
          </div>
          <button type="button" class="zoom-btn" data-act="zoom-in" title="${t('zoomIn')}" aria-label="${t('zoomIn')}" aria-describedby="zoom-value">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M5 12h14M12 5v14" />
            </svg>
          </button>
          <span class="sr-only zoom-value" id="zoom-value" role="status" aria-live="polite" aria-atomic="true">${t('zoomValue', ['1'])}</span>
        </div>
        <div class="row toolbar">
          <div class="aspect-group" role="radiogroup" aria-label="${t('aspectGroupLabel')}">
            <span class="aspect-indicator" aria-hidden="true"></span>
            ${ASPECT_BUTTONS_HTML}
          </div>
          <div class="actions">
            <button type="button" class="btn" data-act="mirror" aria-pressed="false" title="${t('mirror')}" aria-label="${t('mirror')}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 8h14l-4.5-4.5" />
                <path d="M20 16H6l4.5 4.5" />
              </svg>
            </button>
            <button type="button" class="btn" data-act="reset" title="${t('reset')}" aria-label="${t('reset')}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>
          </div>
        </div>
        <div class="footer">
          <button type="button" class="disable-btn" data-act="disable">${t('disableSite')}</button>
        </div>
      </div>
    </div>
  `;

  // Callbacks fire synchronously. Callers must apply the patch and call update() inside
  // onFramingChange so the next pointer event reads the updated framing.
  function createPanel(options = {}) {
    const getSource = typeof options.getSource === 'function' ? options.getSource : () => null;
    const onFramingChange =
      typeof options.onFramingChange === 'function' ? options.onFramingChange : () => {};
    const onFramingCommit =
      typeof options.onFramingCommit === 'function' ? options.onFramingCommit : () => {};
    const onClose = typeof options.onClose === 'function' ? options.onClose : () => {};
    const onDisable = typeof options.onDisable === 'function' ? options.onDisable : () => {};

    let framing = { ...DEFAULT_FRAMING };
    let waiting = { ...DEFAULT_WAITING };
    let dom = null;
    let sourceAspect = DEFAULT_SOURCE_ASPECT;
    let rafId = null;
    let drag = null;
    let fullscreenListening = false;
    let outsideListening = false;
    let zoomAnimTimer = null;
    let aspectAnimationReady = false;
    let aspectAnimFrame = null;

    function liveSourceAspect() {
      const source = getSource();
      let aspect = DEFAULT_SOURCE_ASPECT;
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

    function positionAspectIndicator() {
      if (!dom) return;
      const active = dom.aspectBtns.find((button) => button.dataset.aspect === framing.aspect);
      if (!active || !active.offsetWidth) return;
      if (!aspectAnimationReady) dom.aspectIndicator.style.transition = 'none';
      dom.aspectIndicator.style.width = `${active.offsetWidth}px`;
      dom.aspectIndicator.style.transform = `translateX(${active.offsetLeft}px)`;
    }

    function render() {
      if (!dom) return;
      const zoomProgress = zoomToProgress(framing.zoom) * 100;
      dom.zoomEl.style.setProperty('--zoom-progress', `${zoomProgress}%`);
      const zoomText = t('zoomValue', [String(Math.round(framing.zoom * 100) / 100)]);
      if (dom.zoomValue.textContent !== zoomText) dom.zoomValue.textContent = zoomText;
      dom.zoomOutBtn.disabled = framing.zoom <= MIN_ZOOM;
      dom.zoomInBtn.disabled = framing.zoom >= MAX_ZOOM;
      dom.aspectBtns.forEach((button) => {
        const active = button.dataset.aspect === framing.aspect;
        button.classList.toggle('on', active);
        button.setAttribute('aria-checked', String(active));
        button.tabIndex = active ? 0 : -1;
      });
      positionAspectIndicator();
      dom.mirrorBtn.classList.toggle('on', framing.mirror);
      dom.mirrorBtn.setAttribute('aria-pressed', String(framing.mirror));
      positionCrop();
      applyWaiting();
    }

    function updatePreview() {
      if (!dom || !dom.ctx) return;
      const source = getSource();
      if (!source || source.readyState < 2 || !source.videoWidth || !source.videoHeight) {
        sourceAspect = DEFAULT_SOURCE_ASPECT;
        dom.crop.hidden = true;
        dom.waiting.hidden = false;
        applyWaiting();
        return;
      }
      dom.waiting.hidden = true;
      sourceAspect = source.videoWidth / source.videoHeight;

      const width = PREVIEW_WIDTH;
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
      const stepZoom = (direction) => {
        const position = zoomToProgress(framing.zoom) * ZOOM_SEGMENTS;
        const epsilon = 1e-6;
        const index =
          direction > 0
            ? Math.min(ZOOM_SEGMENTS, Math.floor(position + epsilon) + 1)
            : Math.max(0, Math.ceil(position - epsilon) - 1);
        const zoom = MIN_ZOOM * Math.pow(ZOOM_RATIO, index / ZOOM_SEGMENTS);
        if (!dom) return;
        dom.zoomEl.classList.add('stepping');
        void dom.zoomEl.offsetWidth;
        clearTimeout(zoomAnimTimer);
        zoomAnimTimer = setTimeout(() => {
          zoomAnimTimer = null;
          if (dom) dom.zoomEl.classList.remove('stepping');
        }, ZOOM_STEP_CLEAR_MS);
        onFramingChange(centerPatch({ zoom }));
        onFramingCommit();
      };
      dom.zoomOutBtn.addEventListener('click', () => stepZoom(-1));
      dom.zoomInBtn.addEventListener('click', () => stepZoom(1));

      const selectAspect = (button) => {
        if (button.dataset.aspect === framing.aspect) return;
        onFramingChange(centerPatch({ aspect: button.dataset.aspect }));
        onFramingCommit();
      };
      dom.aspectBtns.forEach((button) => {
        button.addEventListener('click', () => selectAspect(button));
      });
      dom.aspectGroup.addEventListener('keydown', (event) => {
        const steps = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        const step = steps[event.key];
        if (!step) return;
        const current = dom.aspectBtns.indexOf(event.target.closest('.aspect-btn'));
        if (current < 0) return;
        event.preventDefault();
        const count = dom.aspectBtns.length;
        const next = dom.aspectBtns[(current + step + count) % count];
        next.focus();
        selectAspect(next);
      });

      dom.mirrorBtn.addEventListener('click', () => {
        onFramingChange({ mirror: !framing.mirror });
        onFramingCommit();
      });

      dom.resetBtn.addEventListener('click', () => {
        onFramingChange({ ...DEFAULT_FRAMING });
        onFramingCommit();
      });

      dom.disableBtn.addEventListener('click', () => onDisable());

      dom.crop.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        if (event.target.closest('.corner-hit')) return;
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

      shadow.querySelectorAll('.corner-hit').forEach((hit) => {
        hit.addEventListener('pointerdown', (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          const box = cropGeometry(framing, sourceAspect);
          const corner = hit.dataset.handle;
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
          hit.setPointerCapture(event.pointerId);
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
      if (!dom) return;
      const parent = document.fullscreenElement || document.documentElement;
      if (parent && dom.host.parentNode !== parent) parent.appendChild(dom.host);
    }

    function attachHost() {
      const root = document.documentElement;
      if (!root) return false;
      if (!dom.host.isConnected) {
        (document.fullscreenElement || root).appendChild(dom.host);
      }
      return true;
    }

    function mountDom() {
      if (dom) return true;
      if (!document.documentElement) return false;

      const host = document.createElement('div');
      host.id = 'webcam-zoom-host';
      host.style.cssText = FLOATING_HOST_STYLE;
      const shadow = host.attachShadow({ mode: 'open' });
      const parsed = new DOMParser().parseFromString(PANEL_HTML, 'text/html');
      for (const node of [...parsed.head.childNodes, ...parsed.body.childNodes]) {
        shadow.appendChild(document.importNode(node, true));
      }

      const $ = (selector) => shadow.querySelector(selector);
      const panelEl = $('.panel');
      const preview = $('.preview');
      const ctx = preview.getContext('2d');
      if (!ctx) return false;

      dom = {
        host,
        panel: panelEl,
        disableBtn: $('[data-act="disable"]'),
        stage: $('.stage'),
        preview,
        ctx,
        crop: $('.crop'),
        waiting: $('.waiting'),
        waitingTitle: $('.waiting-title'),
        waitingDetail: $('.waiting-detail'),
        zoomEl: $('.zoom'),
        zoomOutBtn: $('[data-act="zoom-out"]'),
        zoomInBtn: $('[data-act="zoom-in"]'),
        zoomValue: $('.zoom-value'),
        aspectGroup: $('.aspect-group'),
        aspectIndicator: $('.aspect-indicator'),
        aspectBtns: Array.from(shadow.querySelectorAll('.aspect-btn')),
        mirrorBtn: $('[data-act="mirror"]'),
        resetBtn: $('[data-act="reset"]'),
      };
      bindEvents(shadow);
      return true;
    }

    function onDocumentPointerDown(event) {
      if (!dom) return;
      if (event.composedPath().includes(dom.host)) return;
      onClose();
    }

    function onDocumentKeyDown(event) {
      if (event.key === 'Escape') onClose();
    }

    function show() {
      if (!mountDom()) return false;
      if (!attachHost()) return false;
      if (!fullscreenListening) {
        document.addEventListener('fullscreenchange', onFullscreenChange);
        fullscreenListening = true;
      }
      if (!outsideListening) {
        document.addEventListener('pointerdown', onDocumentPointerDown, true);
        document.addEventListener('keydown', onDocumentKeyDown, true);
        outsideListening = true;
      }
      render();
      if (!aspectAnimationReady && aspectAnimFrame === null) {
        aspectAnimFrame = requestAnimationFrame(() => {
          aspectAnimFrame = null;
          aspectAnimationReady = true;
          if (dom) dom.aspectIndicator.style.transition = '';
        });
      }
      startPreviewLoop();
      return true;
    }

    function update(next) {
      if (next && typeof next === 'object' && next.framing !== undefined) {
        framing = normalizeFraming(next.framing);
      }
      render();
    }

    function setWaitingWarning(warning) {
      waiting = { ...(warning ? RAW_CAMERA_WAITING : DEFAULT_WAITING) };
      applyWaiting();
    }

    function destroy() {
      stopPreviewLoop();
      clearTimeout(zoomAnimTimer);
      zoomAnimTimer = null;
      if (aspectAnimFrame !== null) {
        cancelAnimationFrame(aspectAnimFrame);
        aspectAnimFrame = null;
      }
      drag = null;
      if (fullscreenListening) {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
        fullscreenListening = false;
      }
      if (outsideListening) {
        document.removeEventListener('pointerdown', onDocumentPointerDown, true);
        document.removeEventListener('keydown', onDocumentKeyDown, true);
        outsideListening = false;
      }
      if (dom) {
        dom.host.remove();
        dom = null;
      }
    }

    return { show, update, setWaitingWarning, destroy };
  }

  globalThis.WebcamZoomPanel = Object.freeze({ createPanel });
})();
