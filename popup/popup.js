(async () => {
  'use strict';

  const { GLOBAL_FRAMING_KEY, normalizeFraming, normalizeSite, storageKey } =
    globalThis.WebcamZoom;
  const enabledBox = document.getElementById('enabled');
  const toggleRow = document.getElementById('toggle-row');
  const scopeRow = document.getElementById('scope-row');
  const scopeBtns = Array.from(document.querySelectorAll('.scope-btn'));
  const panelBtn = document.getElementById('panel-btn');
  const previewBtn = document.getElementById('preview-btn');
  const siteEl = document.getElementById('site');
  const statusEl = document.getElementById('status');
  const noteEl = document.getElementById('note');

  let pageStatus = null;
  let statusError = false;

  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  let origin = null;
  try {
    const url = new URL(tab.url);
    if (url.protocol === 'http:' || url.protocol === 'https:') origin = url.origin;
  } catch (error) {
    // no usable URL (e.g. about: page)
  }

  if (!origin) {
    siteEl.textContent = 'このページでは使えません';
    toggleRow.hidden = true;
    noteEl.textContent = 'http / https のページを開いてください。';
    return;
  }

  const key = storageKey(origin);
  siteEl.textContent = origin;
  previewBtn.hidden = false;

  const state = { globalFraming: normalizeFraming(null), site: normalizeSite(null) };
  const readStored = async () => {
    const all = await browser.storage.local.get([GLOBAL_FRAMING_KEY, key]);
    return {
      globalFraming: normalizeFraming(all[GLOBAL_FRAMING_KEY]),
      site: normalizeSite(all[key]),
    };
  };
  const loaded = await readStored();
  state.globalFraming = loaded.globalFraming;
  state.site = loaded.site;
  enabledBox.checked = state.site.enabled;

  const render = () => {
    const on = enabledBox.checked;
    scopeRow.hidden = !on;
    panelBtn.hidden = !on;
    scopeBtns.forEach((button) => {
      const active = button.dataset.scope === state.site.framingMode;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    });
    const active = on && !!pageStatus && pageStatus.active;
    const warning = on && !!pageStatus && !pageStatus.active && pageStatus.rawCameraActive;
    statusEl.hidden = !on;
    statusEl.classList.toggle('active', active);
    statusEl.classList.toggle('warning', warning);
    if (!on) {
      statusEl.textContent = '';
    } else if (active) {
      statusEl.textContent = 'カメラに適用中です。';
    } else if (warning) {
      statusEl.textContent =
        'カメラが動作中のため、まだ反映されていません。通話でカメラをOFF→ONしてください。';
    } else if (pageStatus) {
      statusEl.textContent = '通話でカメラをオンにすると適用されます。';
    } else {
      // null result or failed query (e.g. stale tab before extension reload)
      statusEl.textContent = 'ページを再読み込みすると状態を確認できます。';
    }
    if (!on) {
      noteEl.textContent = '有効にすると操作パネルが表示されます。';
    } else if (state.site.panelOpen === false) {
      noteEl.textContent = 'パネルは閉じています。ボタンから再表示できます。';
    } else {
      noteEl.textContent = 'ページ右上のパネルでズームと切り抜きを調整できます。';
    }
  };

  async function refreshStatus() {
    if (!enabledBox.checked) {
      pageStatus = null;
      statusError = false;
      render();
      return;
    }
    try {
      const result = await browser.tabs.sendMessage(tab.id, { type: 'get-status' });
      pageStatus =
        result && typeof result === 'object'
          ? {
              active: result.active === true,
              rawCameraActive: result.rawCameraActive === true,
            }
          : null;
      statusError = false;
    } catch (error) {
      pageStatus = null;
      statusError = true;
    }
    render();
  }
  render();
  refreshStatus();

  enabledBox.addEventListener('change', async () => {
    let next = { ...state.site, enabled: enabledBox.checked };
    if (enabledBox.checked) next.panelOpen = true;
    next = normalizeSite(next);
    state.site = next;
    await browser.storage.local.set({ [key]: next });
    render();
    refreshStatus();
  });

  scopeBtns.forEach((button) => {
    button.addEventListener('click', async () => {
      const mode = button.dataset.scope;
      if (mode === state.site.framingMode) return;
      let next = { ...state.site, framingMode: mode };
      if (mode === 'site' && !state.site.framing) {
        next.framing = { ...state.globalFraming };
      }
      next = normalizeSite(next);
      state.site = next;
      await browser.storage.local.set({ [key]: next });
      render();
    });
  });

  panelBtn.addEventListener('click', async () => {
    const fresh = await readStored();
    const next = normalizeSite({ ...fresh.site, enabled: true, panelOpen: true });
    await browser.storage.local.set({ [key]: next });
    window.close();
  });

  previewBtn.addEventListener('click', async () => {
    try {
      await browser.tabs.create({
        url: browser.runtime.getURL('preview/preview.html?origin=' + encodeURIComponent(origin)),
      });
      window.close();
    } catch (error) {
      noteEl.textContent = 'プレビューページを開けませんでした。';
    }
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let changed = false;
    let enabledChanged = false;
    if (changes[GLOBAL_FRAMING_KEY]) {
      state.globalFraming = normalizeFraming(changes[GLOBAL_FRAMING_KEY].newValue);
      changed = true;
    }
    if (changes[key]) {
      const wasEnabled = state.site.enabled;
      state.site = normalizeSite(changes[key].newValue);
      enabledBox.checked = state.site.enabled;
      if (state.site.enabled !== wasEnabled) enabledChanged = true;
      changed = true;
    }
    if (changed) {
      render();
      if (enabledChanged && enabledBox.checked) refreshStatus();
    }
  });
})();
