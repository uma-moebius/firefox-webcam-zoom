import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(new URL('../src/settings.js', import.meta.url), 'utf8'),
  context,
);
const WebcamZoom = context.WebcamZoom;

const close = (actual, expected, epsilon = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
};

test('normalizeSite applies defaults and keeps booleans', () => {
  assert.deepEqual({ ...WebcamZoom.normalizeSite(null) }, { enabled: false, panelOpen: true });
  assert.deepEqual({ ...WebcamZoom.normalizeSite({ enabled: true, panelOpen: false }) }, {
    enabled: true,
    panelOpen: false,
  });
  assert.deepEqual({ ...WebcamZoom.normalizeSite({ enabled: 1, panelOpen: 0 }) }, {
    enabled: true,
    panelOpen: true,
  });
});

test('normalizeFraming clamps and normalizes fields', () => {
  assert.deepEqual({ ...WebcamZoom.normalizeFraming(null) }, {
    zoom: 1,
    cx: 0.5,
    cy: 0.5,
    mirror: false,
    aspect: 'source',
  });

  const normalized = WebcamZoom.normalizeFraming({
    zoom: 99,
    cx: -1,
    cy: 2,
    mirror: 1,
    aspect: '16:9',
  });
  assert.equal(normalized.zoom, 5);
  assert.equal(normalized.cx, 0);
  assert.equal(normalized.cy, 1);
  assert.equal(normalized.mirror, true);
  assert.equal(normalized.aspect, '16:9');

  assert.equal(WebcamZoom.normalizeFraming({ zoom: 0 }).zoom, 1);
  assert.equal(WebcamZoom.normalizeFraming({ aspect: 'bad' }).aspect, 'source');
});

test('aspectRatioValue maps supported aspects and falls back to source', () => {
  assert.equal(WebcamZoom.aspectRatioValue('source', 1.5), 1.5);
  assert.equal(WebcamZoom.aspectRatioValue('16:9', 1.5), 16 / 9);
  assert.equal(WebcamZoom.aspectRatioValue('4:3', 1.5), 4 / 3);
  assert.equal(WebcamZoom.aspectRatioValue('1:1', 1.5), 1);
  assert.equal(WebcamZoom.aspectRatioValue('9:16', 1.5), 9 / 16);
  assert.equal(WebcamZoom.aspectRatioValue('bad', 1.5), 1.5);
});

test('cropGeometry keeps the full frame for source aspect at 1x', () => {
  const box = WebcamZoom.cropGeometry({}, 16 / 9);
  close(box.width, 1);
  close(box.height, 1);
  close(box.left, 0);
  close(box.top, 0);
  close(box.ratio, 16 / 9);
  close(box.sourceAspect, 16 / 9);
});

test('cropGeometry fits the selected aspect within the source', () => {
  const oneToOne = WebcamZoom.cropGeometry(
    { zoom: 1, cx: 0.5, cy: 0.5, aspect: '1:1' },
    16 / 9,
  );
  close(oneToOne.width, 9 / 16);
  close(oneToOne.height, 1);
  close(oneToOne.left, (1 - 9 / 16) / 2);
  close(oneToOne.ratio, 1);

  const wideOnTall = WebcamZoom.cropGeometry(
    { zoom: 2, cx: 0.5, cy: 0.5, aspect: '16:9' },
    4 / 3,
  );
  close(wideOnTall.width, 0.5);
  close(wideOnTall.height, 0.375);
  close(wideOnTall.ratio, 16 / 9);

  const tallOnWide = WebcamZoom.cropGeometry(
    { zoom: 1, cx: 0.5, cy: 0.5, aspect: '9:16' },
    16 / 9,
  );
  close(tallOnWide.height, 1);
  close(tallOnWide.width, 9 / 16 / (16 / 9));
});

test('cropGeometry clamps the crop center inside the source', () => {
  const box = WebcamZoom.cropGeometry({ zoom: 2, cx: 0, cy: 1, aspect: 'source' }, 4 / 3);
  close(box.width, 0.5);
  close(box.height, 0.5);
  close(box.cx, 0.25);
  close(box.cy, 0.75);
  close(box.left, 0);
  close(box.top, 0.5);
});

test('cropGeometry falls back to 16:9 for an invalid source aspect', () => {
  const box = WebcamZoom.cropGeometry({}, Number.NaN);
  close(box.sourceAspect, WebcamZoom.DEFAULT_SOURCE_ASPECT);
  assert.equal(WebcamZoom.DEFAULT_SOURCE_ASPECT, 16 / 9);
});
