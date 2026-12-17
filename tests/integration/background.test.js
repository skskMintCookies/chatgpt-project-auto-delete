const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createProtocolContext, runSource } = require('../fixtures/source');

function backgroundFixture({ storedId, tabs = [], error = null } = {}) {
  const calls = { creates: [], writes: [], locks: [] };
  let stored = storedId;
  let listener;
  let tail = Promise.resolve();
  const popup = 'chrome-extension://test/popup/popup.html';
  const context = createProtocolContext({
    importScripts: () => {},
    navigator: { locks: { request(name, callback) {
      calls.locks.push(name);
      const next = tail.then(callback);
      tail = next.catch(() => {});
      return next;
    } } },
    chrome: {
      storage: { session: {
        get: async () => ({ projectsTabId: stored }),
        set: async (value) => { calls.writes.push(value.projectsTabId); stored = value.projectsTabId; },
      } },
      tabs: {
        query: async () => tabs.slice(),
        create: async (options) => {
          calls.creates.push(options);
          if (error) throw error;
          const tab = { id: 99, url: options.url };
          tabs.push(tab);
          return tab;
        },
      },
      runtime: { getURL: () => popup, onMessage: { addListener: (fn) => { listener = fn; } } },
    },
  });
  runSource(context, 'background/background.js');
  function request(message = { type: 'OPEN_PROJECTS_TAB' }, sender = { url: popup }) {
    return new Promise((resolve) => {
      const accepted = listener(message, sender, (value) => resolve(JSON.parse(JSON.stringify(value))));
      if (!accepted) resolve(false);
    });
  }
  return { calls, request };
}

for (const [name, initial, expected] of [
  ['未作成', {}, 99],
  ['既存タブを再利用', { storedId: 7, tabs: [{ id: 7, url: 'https://chatgpt.com/projects' }] }, 7],
  ['閉じたタブを置換', { storedId: 7 }, 99],
  ['別ページに移動したタブを置換', { storedId: 7, tabs: [{ id: 7, url: 'https://chatgpt.com/' }] }, 99],
  ['移動先URLを優先', { storedId: 7, tabs: [{ id: 7, url: 'https://chatgpt.com/', pendingUrl: 'https://chatgpt.com/projects' }] }, 7],
]) {
  test(`タブ管理: ${name}`, async () => {
    const { calls, request } = backgroundFixture(initial);
    assert.deepEqual(await request(), { tabId: expected });
    assert.deepEqual(calls.creates.map(({ url, active }) => ({ url, active })), expected === 99 ? [{ url: 'https://chatgpt.com/projects', active: false }] : []);
    assert.deepEqual(calls.writes, expected === 99 ? [99] : []);
  });
}

test('同時要求は同一ロック内で直列化し、タブを重複作成しない', async () => {
  const { calls, request } = backgroundFixture();
  assert.deepEqual(await Promise.all([request(), request(), request()]), Array(3).fill({ tabId: 99 }));
  assert.equal(calls.creates.length, 1);
  assert.deepEqual(calls.locks, Array(3).fill('projects-tab'));
});

test('送信元、要求種別、APIエラーを検証する', async () => {
  const { calls, request } = backgroundFixture({ error: new Error('作成失敗') });
  assert.equal(await request({ type: 'unknown' }), false);
  assert.equal(await request(undefined, { url: 'https://chatgpt.com/projects' }), false);
  assert.deepEqual(await request(), { error: '作成失敗' });
  assert.equal(calls.writes.length, 0);
});
