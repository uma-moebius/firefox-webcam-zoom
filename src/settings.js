(() => {
  'use strict';

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;
  const GLOBAL_FRAMING_KEY = 'framing:global';
  const ASPECT_OPTIONS = Object.freeze([
    Object.freeze({ value: 'source', label: '元のまま' }),
    Object.freeze({ value: '16:9', label: '16:9' }),
    Object.freeze({ value: '4:3', label: '4:3' }),
    Object.freeze({ value: '1:1', label: '1:1' }),
    Object.freeze({ value: '9:16', label: '9:16' }),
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
    framingMode: 'global',
    framing: null,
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
        return 16 / 9;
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
        : 16 / 9;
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
    const hasLegacyFraming = 'zoom' in src || 'cx' in src || 'cy' in src || 'mirror' in src;
    let framingMode = 'global';
    if (src.framingMode === 'site' || src.framingMode === 'global') {
      framingMode = src.framingMode;
    } else if (hasLegacyFraming) {
      // Before global settings existed, every site stored its own framing at the top level.
      framingMode = 'site';
    }

    let framing = null;
    if (src.framing && typeof src.framing === 'object') {
      framing = normalizeFraming(src.framing);
    } else if (hasLegacyFraming) {
      framing = normalizeFraming(src);
    }

    return {
      enabled: !!src.enabled,
      panelOpen: src.panelOpen !== false,
      framingMode,
      framing,
    };
  }

  function resolveFraming(site, globalFraming) {
    return site.framingMode === 'site' && site.framing ? site.framing : globalFraming;
  }

  const storageKey = (origin) => 'site:' + origin;

  globalThis.WebcamZoom = Object.freeze({
    MIN_ZOOM,
    MAX_ZOOM,
    GLOBAL_FRAMING_KEY,
    ASPECT_OPTIONS,
    DEFAULT_FRAMING,
    DEFAULT_SITE,
    clamp,
    normalizeAspect,
    aspectRatioValue,
    cropGeometry,
    normalizeFraming,
    normalizeSite,
    resolveFraming,
    storageKey,
  });
})();
