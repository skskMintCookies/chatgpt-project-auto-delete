const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, statSync } = require('node:fs');
const { join, dirname, resolve } = require('node:path');
const { Script } = require('node:vm');
const { SOURCE, CONTENT_FILES, readSource } = require('../fixtures/source');

const manifest = JSON.parse(readSource('manifest.json'));
const popupPath = manifest.action.default_popup;
const html = readSource(popupPath);

test('Manifest V3、権限、起動ファイルの契約', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+(?:\.\d+){0,3}$/);
  assert.deepEqual(manifest.permissions.slice().sort(), ['scripting', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['https://chatgpt.com/*']);
  for (const file of [manifest.background.service_worker, popupPath, ...CONTENT_FILES]) {
    assert.ok(statSync(join(SOURCE, file)).isFile(), file);
  }
});

test('全JavaScriptの構文とポップアップ参照先', () => {
  for (const file of readdirSync(SOURCE, { recursive: true }).filter((file) => file.endsWith('.js'))) {
    assert.doesNotThrow(() => new Script(readSource(file), { filename: file }));
  }
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(refs, ['popup.css', '../shared/protocol.js', 'layout.js', 'popup.js']);
  for (const file of refs) {
    assert.ok(statSync(resolve(SOURCE, dirname(popupPath), file)).isFile(), file);
  }
});

test('ポップアップの必須操作要素のIDは重複しない', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['refresh', 'show-tab', 'status', 'operation', 'notice', 'progress', 'count', 'select-all', 'clear-all', 'projects', 'delete']) {
    assert.ok(ids.includes(id), id);
  }
});
