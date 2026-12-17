const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { browserSuite, TEST_TIMEOUT_MS } = require('../fixtures/browser');
const { SOURCE, SOURCE_FILE, PROJECT_DELETION_FILES } = require('../fixtures/source');
const { trackDomResources, NO_DOM_RESOURCES } = require('../fixtures/resources');
const pageFor = browserSuite();

async function connected(t, prepare = null, useClock = false) {
  const page = await pageFor(t, PROJECT_DELETION_FILES);
  await page.addScriptTag({ path: join(__dirname, '../fixtures/chrome.js') });
  if (prepare) await page.evaluate(prepare);
  if (useClock) await page.clock.install();
  await page.addScriptTag({ path: join(SOURCE, SOURCE_FILE.CONTENT) });
  await page.evaluate(() => { globalThis.port = mockChrome.connect(); });
  return page;
}

async function ready(page) {
  await page.waitForFunction(() => mockChrome.state(port)?.list.status === 'ready');
  return page.evaluate(() => mockChrome.state(port).list);
}

test('接続と再注入: 一覧IDの安定性、送信元とポート名、接続解除', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t);
  const initial = await ready(page);
  assert.equal(new Set(initial.projects.map((project) => project.id)).size, 3);
  await page.addScriptTag({ path: join(SOURCE, SOURCE_FILE.CONTENT) });
  const result = await page.evaluate(() => {
    const badName = mockChrome.connect('wrong-port');
    const badSender = mockChrome.connect(undefined, 'https://chatgpt.com/projects');
    const second = mockChrome.connect();
    return { listeners: chrome.runtime.onConnect.size, badName: badName.sent, badSender: badSender.sent, state: mockChrome.state(second).list };
  });
  assert.equal(result.listeners, 1);
  assert.deepEqual(result.badName, []);
  assert.deepEqual(result.badSender, []);
  assert.deepEqual(result.state, initial);
});

test('一覧変更では既存IDを維持し、検索条件やアカウント変更で適切に無効化する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t);
  const initial = await ready(page);
  await page.evaluate(() => fixture.add('追加'));
  await page.waitForFunction(() => mockChrome.state(port).list.projects.length === 4);
  const added = await ready(page);
  assert.notEqual(added.revision, initial.revision);
  assert.deepEqual(added.projects.slice(0, 3), initial.projects);
  await page.evaluate(() => { document.documentElement.dataset.themeAccountId = 'changed'; });
  await page.waitForFunction((revision) => mockChrome.state(port).list.revision !== revision, added.revision);
  const changed = await ready(page);
  assert.ok(changed.projects.every((project) => !added.projects.some((previous) => previous.id === project.id)));
  await page.locator('#projects-index-search').fill('検索');
  await page.waitForFunction(() => mockChrome.state(port).list.status === 'error');
  assert.deepEqual(await page.evaluate(() => { const { revision, projects } = mockChrome.state(port).list; return { revision, projects }; }), { revision: null, projects: [] });
  await page.locator('#projects-index-search').fill('');
  await ready(page);
});

test('不正な削除要求、未定義要求、要求IDなしでは削除操作を実行しない', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t);
  const list = await ready(page);
  const id = list.projects[0].id;
  const requests = [
    { type: 'DELETE', revision: list.revision, ids: [id] },
    { type: 'UNDEFINED', requestId: 'unknown' },
    { type: 'DELETE', requestId: 'stale', revision: 'stale', ids: [id] },
    { type: 'DELETE', requestId: 'empty', revision: list.revision, ids: [] },
    { type: 'DELETE', requestId: 'non-array', revision: list.revision, ids: id },
    { type: 'DELETE', requestId: 'non-string', revision: list.revision, ids: [1] },
    { type: 'DELETE', requestId: 'duplicate', revision: list.revision, ids: [id, id] },
    { type: 'DELETE', requestId: 'missing', revision: list.revision, ids: ['absent'] },
  ];
  const result = await page.evaluate((requests) => {
    for (const request of requests) port.onMessage.emit(request);
    return { replies: port.sent.filter((message) => message.type === 'REPLY'), opened: fixture.opened, names: fixture.names() };
  }, requests);
  assert.equal(result.replies.length, requests.length);
  assert.ok(result.replies.every((reply) => !reply.accepted && reply.reason));
  assert.deepEqual(result.opened, []);
  assert.deepEqual(result.names, ['同名', '同名', '別名']);
});

test('読み込み途中の一覧を待ち、別要求を拒否し、読み込み後に一覧を公開する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t, () => document.querySelector('[data-projects-rows]').replaceChildren());
  const status = await page.evaluate(() => {
    port.onMessage.emit({ type: 'SCAN', requestId: 'busy' });
    return { list: mockChrome.state(port).list.status, reply: mockChrome.reply(port, 'busy') };
  });
  assert.equal(status.list, 'loading');
  assert.equal(status.reply.accepted, false);
  await page.evaluate(() => fixture.reset(['読込後']));
  assert.deepEqual((await ready(page)).projects.map((project) => project.name), ['読込後']);
});

test('削除中の重複要求を拒否し、接続を閉じても削除を継続し、再接続で進捗を取得する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t);
  const list = await ready(page);
  await page.evaluate(({ revision, projects }) => {
    fixture.mode = PROJECT_MODE.DEFERRED;
    port.onMessage.emit({ type: 'DELETE', requestId: 'start', revision, ids: [projects[0].id] });
  }, list);
  await page.waitForFunction(() => !!fixture.pendingConfirm);
  const busy = await page.evaluate(({ revision, projects }) => {
    port.onMessage.emit({ type: 'SCAN', requestId: 'scan' });
    port.onMessage.emit({ type: 'DELETE', requestId: 'delete', revision, ids: [projects[1].id] });
    const replies = ['start', 'scan', 'delete'].map((id) => mockChrome.reply(port, id).accepted);
    port.disconnect();
    globalThis.port = mockChrome.connect();
    return { replies, state: mockChrome.state(port).operation };
  }, list);
  assert.deepEqual(busy.replies, [true, false, false]);
  assert.equal(busy.state.status, 'verify');
  assert.equal(busy.state.completed, 0);
  await page.evaluate(() => fixture.pendingConfirm());
  await page.waitForFunction(() => mockChrome.state(port).operation.status === 'completed');
  assert.equal(await page.evaluate(() => mockChrome.state(port).operation.completed), 1);
  assert.deepEqual(await page.evaluate(() => fixture.confirmed), ['fixture-project-1']);
});

test('複数削除の途中失敗では残りの要求を中止し、確定済み件数を維持する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t, () => { fixture.reset(['A', 'B', 'C']); fixture.failName = 'B'; });
  const list = await ready(page);
  await page.evaluate(({ revision, projects }) => port.onMessage.emit({ type: 'DELETE', requestId: 'batch', revision, ids: projects.map((project) => project.id).reverse() }), list);
  await page.waitForFunction(() => mockChrome.state(port).operation.status === 'failed');
  const result = await page.evaluate(() => ({ state: mockChrome.state(port).operation, names: fixture.names(), confirmed: fixture.confirmed, opened: fixture.opened }));
  assert.equal(result.state.completed, 1);
  assert.equal(result.state.total, 3);
  assert.deepEqual(result.names, ['B', 'C']);
  assert.deepEqual(result.confirmed, ['fixture-project-1']);
  assert.deepEqual(result.opened, ['fixture-project-1', 'fixture-project-2']);
});

test('確定後に一覧が更新されない場合は結果未確認で停止する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t);
  const list = await ready(page);
  await page.clock.install();
  await page.evaluate(({ revision, projects }) => {
    fixture.mode = PROJECT_MODE.NO_REMOVAL;
    port.onMessage.emit({ type: 'DELETE', requestId: 'unknown', revision, ids: projects.map((project) => project.id) });
  }, list);
  await page.waitForFunction(() => fixture.confirmed.length === 1);
  await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
  await page.waitForFunction(() => mockChrome.state(port).operation.status === 'unknown');
  assert.equal(await page.evaluate(() => mockChrome.state(port).operation.completed), 0);
  assert.deepEqual(await page.evaluate(() => fixture.confirmed), ['fixture-project-1']);
});

test('一覧の確認期限が過ぎた場合は具体的なエラーと空の一覧を公開する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t, () => document.querySelector('[data-projects-rows]').replaceChildren(), true);
  await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
  await page.waitForFunction(() => mockChrome.state(port).list.status === 'error');
  const list = await page.evaluate(() => mockChrome.state(port).list);
  assert.match(list.message, /読み込み完了を確認できません/);
  assert.equal(list.revision, null);
  assert.deepEqual(list.projects, []);
});

test('全接続解除後は監視を解除し、再接続で現在の一覧に同期する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t, trackDomResources);
  const list = await ready(page);
  const active = { observers: 1, input: 1, popstate: 1, timers: 0 };
  assert.deepEqual(await page.evaluate(() => domResources()), active);
  const result = await page.evaluate(async () => {
    const second = mockChrome.connect();
    port.disconnect();
    const oneRemaining = domResources();
    second.disconnect();
    const disconnected = domResources();
    const before = second.sent.length;
    fixture.add('接続解除後');
    await Promise.resolve();
    const after = second.sent.length;
    globalThis.port = mockChrome.connect();
    return { oneRemaining, disconnected, before, after, reconnected: domResources(), list: mockChrome.state(port).list };
  });
  assert.deepEqual(result.oneRemaining, active);
  assert.deepEqual(result.disconnected, NO_DOM_RESOURCES);
  assert.equal(result.before, result.after);
  assert.deepEqual(result.reconnected, active);
  assert.deepEqual(result.list.projects.slice(0, list.projects.length), list.projects);
  assert.equal(result.list.projects.at(-1).name, '接続解除後');
});

test('複数削除の全状態遷移と件数・残存一覧を検証する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connected(t);
  const list = await ready(page);
  await page.evaluate(({ revision, projects }) => {
    port.onMessage.emit({ type: 'DELETE', requestId: 'batch-success', revision, ids: [projects[2].id, projects[0].id] });
  }, list);
  await page.waitForFunction(() => mockChrome.state(port).operation.status === 'completed');
  const result = await page.evaluate(() => {
    const operations = port.sent.filter((message) => message.type === 'STATE').map(({ operation }) => [operation.status, operation.completed, operation.total]);
    return {
      transitions: operations.filter((operation, index) => index === 0 || JSON.stringify(operation) !== JSON.stringify(operations[index - 1])),
      list: mockChrome.state(port).list.projects,
      confirmed: fixture.confirmed,
      reply: mockChrome.reply(port, 'batch-success').accepted,
    };
  });
  assert.equal(result.reply, true);
  assert.deepEqual(result.transitions, [
    ['idle', 0, 0], ['checking', 0, 2], ['menu', 0, 2], ['dialog', 0, 2], ['verify', 0, 2],
    ['checking', 1, 2], ['menu', 1, 2], ['dialog', 1, 2], ['verify', 1, 2],
    ['checking', 2, 2], ['completed', 2, 2],
  ]);
  assert.deepEqual(result.confirmed, ['fixture-project-1', 'fixture-project-3']);
  assert.deepEqual(result.list, [list.projects[1]]);
});
