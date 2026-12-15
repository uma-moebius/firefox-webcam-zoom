(() => {
  'use strict';

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;
  const GLOBAL_FRAMING_KEY = 'framing:global';

  const DEFAULT_FRAMING = Object.freeze({ zoom: 1, cx: 0.5, cy: 0.5, mirror: false });
  const DEFAULT_SITE = Object.freeze({
    enabled: false,
    panelOpen: true,
    framingMode: 'global',
    framing: null,
  });

  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const num = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

  function normalizeFraming(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const zoom = clamp(num(src.zoom, DEFAULT_FRAMING.zoom), MIN_ZOOM, MAX_ZOOM);
    const half = 0.5 / zoom;
    return {
      zoom,
      cx: clamp(num(src.cx, DEFAULT_FRAMING.cx), half, 1 - half),
      cy: clamp(num(src.cy, DEFAULT_FRAMING.cy), half, 1 - half),
      mirror: !!src.mirror,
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
    DEFAULT_FRAMING,
    DEFAULT_SITE,
    clamp,
    normalizeFraming,
    normalizeSite,
    resolveFraming,
    storageKey,
  });
})();
