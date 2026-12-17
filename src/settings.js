(() => {
  'use strict';

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;
  const GLOBAL_FRAMING_KEY = 'framing:global';
  const DEFAULT_SOURCE_ASPECT = 16 / 9;
  // Aspect values and ratio logic are duplicated between isolated-world settings.js
  // (source of truth) and MAIN-world page-patch.js; keep them in sync.
  const ASPECT_OPTIONS = Object.freeze([
    Object.freeze({ value: 'source', labelKey: 'aspectSource' }),
    Object.freeze({ value: '16:9', labelKey: 'aspect16x9' }),
    Object.freeze({ value: '4:3', labelKey: 'aspect4x3' }),
    Object.freeze({ value: '1:1', labelKey: 'aspect1x1' }),
    Object.freeze({ value: '9:16', labelKey: 'aspect9x16' }),
  ]);

  const DEFAULT_FRAMING = Object.freeze({
    zoom: 1,
    cx: 0.5,
    cy: 0.5,
    mirror: false,
    aspect: 'source',
  });
  const DEFAULT_SITE = Object.freeze({
    enabled: false,
    panelOpen: true,
  });

  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const num = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

  function normalizeAspect(value) {
    return ASPECT_OPTIONS.some((option) => option.value === value) ? value : 'source';
  }

  function aspectRatioValue(aspect, sourceAspect) {
    switch (aspect) {
      case '16:9':
        return DEFAULT_SOURCE_ASPECT;
      case '4:3':
        return 4 / 3;
      case '1:1':
        return 1;
      case '9:16':
        return 9 / 16;
      default:
        return sourceAspect;
    }
  }

  function normalizeFraming(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const zoom = clamp(num(src.zoom, DEFAULT_FRAMING.zoom), MIN_ZOOM, MAX_ZOOM);
    return {
      zoom,
      cx: clamp(num(src.cx, DEFAULT_FRAMING.cx), 0, 1),
      cy: clamp(num(src.cy, DEFAULT_FRAMING.cy), 0, 1),
      mirror: !!src.mirror,
      aspect: normalizeAspect(src.aspect),
    };
  }

  function cropGeometry(framing, sourceAspect) {
    const f = normalizeFraming(framing);
    const sa =
      typeof sourceAspect === 'number' && Number.isFinite(sourceAspect) && sourceAspect > 0
        ? sourceAspect
        : DEFAULT_SOURCE_ASPECT;
    const ratio = aspectRatioValue(f.aspect, sa);
    let width;
    let height;
    if (ratio >= sa) {
      width = 1 / f.zoom;
      height = sa / (ratio * f.zoom);
    } else {
      height = 1 / f.zoom;
      width = ratio / (sa * f.zoom);
    }
    width = clamp(width, 0, 1);
    height = clamp(height, 0, 1);
    const cx = clamp(f.cx, width / 2, 1 - width / 2);
    const cy = clamp(f.cy, height / 2, 1 - height / 2);
    return {
      width,
      height,
      cx,
      cy,
      left: cx - width / 2,
      top: cy - height / 2,
      ratio,
      sourceAspect: sa,
    };
  }

  function normalizeSite(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: !!src.enabled,
      panelOpen: src.panelOpen !== false,
    };
  }

  const storageKey = (origin) => 'site:' + origin;

  globalThis.WebcamZoom = Object.freeze({
    MIN_ZOOM,
    MAX_ZOOM,
    GLOBAL_FRAMING_KEY,
    ASPECT_OPTIONS,
    DEFAULT_FRAMING,
    DEFAULT_SITE,
    DEFAULT_SOURCE_ASPECT,
    clamp,
    normalizeAspect,
    aspectRatioValue,
    normalizeFraming,
    cropGeometry,
    normalizeSite,
    storageKey,
  });
})();
