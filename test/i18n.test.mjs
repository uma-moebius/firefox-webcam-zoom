import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const readJson = (relative) => JSON.parse(read(relative));

const manifest = readJson('manifest.json');
const en = readJson('_locales/en/messages.json');
const ja = readJson('_locales/ja/messages.json');
const panelSource = read('src/panel.js');
const settingsSource = read('src/settings.js');

test('manifest declares English as default locale and all message keys exist', () => {
  assert.equal(manifest.default_locale, 'en');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ja).sort());

  const manifestText = JSON.stringify(manifest);
  const messageKeys = [...manifestText.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)].map((m) => m[1]);
  assert.ok(messageKeys.includes('extensionName'));
  assert.ok(messageKeys.includes('extensionDescription'));
  for (const key of messageKeys) {
    assert.ok(en[key] && en[key].message, `missing en:${key}`);
    assert.ok(ja[key] && ja[key].message, `missing ja:${key}`);
  }
});

test('all UI message keys used by the panel exist in both locales', () => {
  const used = new Set();
  for (const match of panelSource.matchAll(/\bt\('([^']+)'/g)) used.add(match[1]);
  for (const match of settingsSource.matchAll(/labelKey: '([^']+)'/g)) used.add(match[1]);

  for (const key of used) {
    assert.ok(en[key] && en[key].message, `missing en:${key}`);
    assert.ok(ja[key] && ja[key].message, `missing ja:${key}`);
  }
});

test('message placeholders are declared', () => {
  for (const [locale, messages] of Object.entries({ en, ja })) {
    for (const [key, entry] of Object.entries(messages)) {
      const refs = [...entry.message.matchAll(/\$([A-Za-z0-9_]+)\$/g)].map((m) => m[1].toLowerCase());
      const declared = new Set(Object.keys(entry.placeholders || {}).map((name) => name.toLowerCase()));
      for (const ref of refs) {
        assert.ok(declared.has(ref), `${locale}:${key} references undeclared placeholder $${ref}$`);
      }
    }
  }
  assert.equal(en.zoomValue.placeholders.value.content, '$1');
  assert.equal(ja.aspectTitle.placeholders.ratio.content, '$1');
});

test('source files contain no hard-coded Japanese UI strings', () => {
  for (const relative of ['src/panel.js', 'src/settings.js', 'src/content.js', 'src/background.js']) {
    const source = read(relative);
    assert.doesNotMatch(source, /[\u3040-\u30ff\u4e00-\u9faf]/, relative);
  }
});

test('manifest files and icons referenced by the extension exist', () => {
  const manifestJson = manifest;
  assert.equal(manifestJson.manifest_version, 3);
  assert.equal(manifestJson.browser_specific_settings.gecko.data_collection_permissions.required[0], 'none');

  const files = [
    ...Object.values(manifestJson.icons),
    ...Object.values(manifestJson.action.default_icon),
    ...manifestJson.background.scripts,
    ...manifestJson.content_scripts.flatMap((entry) => entry.js),
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
  for (const locale of ['en', 'ja']) {
    assert.ok(fs.existsSync(path.join(root, '_locales', locale, 'messages.json')));
  }
});
