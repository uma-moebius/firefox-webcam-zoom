(() => {
  'use strict';

  const { normalizeSite, storageKey } = globalThis.WebcamZoom;
  const LOG_PREFIX = '[Webcam Zoom]';

  browser.action.onClicked.addListener(async (tab) => {
    if (!tab || typeof tab.id !== 'number' || typeof tab.url !== 'string') return;
    let url;
    try {
      url = new URL(tab.url);
    } catch (error) {
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    const key = storageKey(url.origin);
    try {
      const stored = await browser.storage.local.get(key);
      const site = normalizeSite(stored[key]);
      const next = site.enabled
        ? normalizeSite({ ...site, panelOpen: !site.panelOpen })
        : normalizeSite({ ...site, enabled: true, panelOpen: true });
      await browser.storage.local.set({ [key]: next });
    } catch (error) {
      console.warn(`${LOG_PREFIX} failed to update site state`, error);
    }
  });
})();
