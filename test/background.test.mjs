import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function setupBackground() {
  const store = {};
  const listeners = [];
  const browser = {
    action: {
      onClicked: {
        addListener(listener) {
          listeners.push(listener);
        },
      },
    },
    storage: {
      local: {
        async get(key) {
          return { [key]: store[key] };
        },
        async set(values) {
          Object.assign(store, values);
        },
      },
    },
  };
  const context = vm.createContext({ browser, URL, console });
  const read = (file) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  vm.runInContext(read('settings.js'), context);
  vm.runInContext(read('background.js'), context);
  return { store, listeners };
}

test('toolbar click enables a site and toggles panel visibility', async () => {
  const { store, listeners } = setupBackground();
  assert.equal(listeners.length, 1);
  const onClicked = listeners[0];

  await onClicked({ url: 'https://meet.example.com/room/1' });
  assert.deepEqual({ ...store['site:https://meet.example.com'] }, { enabled: true, panelOpen: true });

  await onClicked({ url: 'https://meet.example.com/room/1' });
  assert.deepEqual({ ...store['site:https://meet.example.com'] }, { enabled: true, panelOpen: false });

  await onClicked({ url: 'https://meet.example.com/other' });
  assert.deepEqual({ ...store['site:https://meet.example.com'] }, { enabled: true, panelOpen: true });
});

test('toolbar click keeps sites independent', async () => {
  const { store, listeners } = setupBackground();
  const onClicked = listeners[0];

  await onClicked({ url: 'https://zoom.example.com/' });
  await onClicked({ url: 'https://discord.example.com/' });

  assert.deepEqual({ ...store['site:https://zoom.example.com'] }, { enabled: true, panelOpen: true });
  assert.deepEqual({ ...store['site:https://discord.example.com'] }, { enabled: true, panelOpen: true });

  await onClicked({ url: 'https://zoom.example.com/' });
  assert.deepEqual({ ...store['site:https://zoom.example.com'] }, { enabled: true, panelOpen: false });
  assert.deepEqual({ ...store['site:https://discord.example.com'] }, { enabled: true, panelOpen: true });
});

test('toolbar click ignores unsupported tabs and invalid URLs', async () => {
  const { store, listeners } = setupBackground();
  const onClicked = listeners[0];

  await onClicked(null);
  await onClicked({});
  await onClicked({ url: 'about:blank' });
  await onClicked({ url: 'file:///tmp/test.html' });
  await onClicked({ url: 'http://plain.example.com/' });
  await onClicked({ url: 'not a url' });

  assert.deepEqual(store, {});
});
