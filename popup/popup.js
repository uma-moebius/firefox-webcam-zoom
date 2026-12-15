(async () => {
  'use strict';

  const { GLOBAL_FRAMING_KEY, normalizeFraming, normalizeSite, storageKey } =
    globalThis.WebcamZoom;
  const enabledBox = document.getElementById('enabled');
  const toggleRow = document.getElementById('toggle-row');
  const scopeRow = document.getElementById('scope-row');
  const scopeBtns = Array.from(document.querySelectorAll('.scope-btn'));
  const panelBtn = document.getElementById('panel-btn');
  const siteEl = document.getElementById('site');
  const noteEl = document.getElementById('note');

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
    if (!on) {
      noteEl.textContent = '有効にすると操作パネルが表示されます。';
    } else if (state.site.panelOpen === false) {
      noteEl.textContent = 'パネルは閉じています。ボタンから再表示できます。';
    } else {
      noteEl.textContent = 'ページ右上のパネルでズームと切り抜きを調整できます。';
    }
  };
  render();

  enabledBox.addEventListener('change', async () => {
    let next = { ...state.site, enabled: enabledBox.checked };
    if (enabledBox.checked) next.panelOpen = true;
    next = normalizeSite(next);
    state.site = next;
    await browser.storage.local.set({ [key]: next });
    render();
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

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let changed = false;
    if (changes[GLOBAL_FRAMING_KEY]) {
      state.globalFraming = normalizeFraming(changes[GLOBAL_FRAMING_KEY].newValue);
      changed = true;
    }
    if (changes[key]) {
      state.site = normalizeSite(changes[key].newValue);
      enabledBox.checked = state.site.enabled;
      changed = true;
    }
    if (changed) render();
  });
})();
