const { test } = require('node:test');
const assert = require('node:assert/strict');
const { popupSuite, waitCount, confirmDeletion, TEST_TIMEOUT_MS } = require('../fixtures/browser');
const pageFor = popupSuite();
const projects = [{ id: 'a', name: '同名' }, { id: 'b', name: '同名' }, { id: 'c', name: '<b>文字列</b>' }];

async function connect(t) {
  const page = await pageFor(t);
  await page.waitForFunction(() => mockChrome.calls.ports.length === 1);
  await page.evaluate((projects) => mockChrome.emitState(mockChrome.calls.ports[0], projects), projects);
  await waitCount(page, '3 / 3 件選択');
  return page;
}

test('一覧と選択操作、同名ID、HTMLを文字列として表示、確認キャンセル', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connect(t);
  assert.equal(await page.locator('#projects input:checked').count(), 3);
  assert.equal(await page.locator('#projects b').count(), 0);
  assert.equal(await page.locator('#projects span').last().textContent(), projects[2].name);
  await page.locator('#clear-all').click();
  await waitCount(page, '0 / 3 件選択');
  assert.equal(await page.locator('#delete').isDisabled(), true);
  await page.locator('#projects input').nth(1).check();
  await waitCount(page, '1 / 3 件選択');
  await confirmDeletion(page, false);
  assert.deepEqual(await page.evaluate(() => mockChrome.calls.ports[0].sent), []);
  await confirmDeletion(page);
  const request = await page.evaluate(() => mockChrome.calls.ports[0].sent[0]);
  assert.equal(request.type, 'DELETE');
  assert.equal(request.revision, 'fixture-revision');
  assert.deepEqual(request.ids, ['b']);
  assert.equal(await page.locator('#refresh').isDisabled(), true);
  assert.equal(await page.locator('#projects input').first().isDisabled(), true);
  await page.evaluate((request) => mockChrome.calls.ports[0].onMessage.emit({ type: 'REPLY', requestId: request.requestId, accepted: true, reason: '' }), request);
  assert.equal(await page.locator('#refresh').isDisabled(), true);
  await page.evaluate((projects) => mockChrome.emitState(mockChrome.calls.ports[0], projects, { operation: { status: 'verify', total: 1 } }), projects);
  assert.equal(await page.locator('#progress').isVisible(), true);
  assert.equal(await page.locator('#delete').isDisabled(), true);
  await page.evaluate((projects) => mockChrome.emitState(mockChrome.calls.ports[0], [projects[0], projects[2]], { list: { revision: 'after-delete' }, operation: { status: 'completed', completed: 1, total: 1 } }), projects);
  await waitCount(page, '0 / 2 件選択');
  assert.equal(await page.locator('#progress').isHidden(), true);
  await page.locator('#select-all').click();
  await waitCount(page, '2 / 2 件選択');
});

test('不一致の応答IDを無視し、拒否理由を表示し、再取得できる', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connect(t);
  await page.locator('#refresh').click();
  await page.evaluate(() => {
    const port = mockChrome.calls.ports[0];
    port.onMessage.emit({ type: 'REPLY', requestId: 'wrong', accepted: false, reason: 'wrong' });
  });
  assert.equal(await page.locator('#refresh').isDisabled(), true);
  await page.evaluate(() => {
    const port = mockChrome.calls.ports[0];
    port.onMessage.emit({ type: 'REPLY', requestId: port.sent[0].requestId, accepted: false, reason: '一覧が変更されました' });
  });
  assert.equal(await page.locator('#notice').textContent(), '一覧が変更されました');
  assert.equal(await page.locator('#refresh').isEnabled(), true);
  await page.locator('#show-tab').click();
  assert.deepEqual(await page.evaluate(() => mockChrome.calls.windows), [{ id: 19, options: { focused: true } }]);
});

test('通信切断時は一覧と選択と進捗を初期化する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connect(t);
  await confirmDeletion(page);
  await page.evaluate((projects) => {
    const port = mockChrome.calls.ports[0];
    port.onMessage.emit({ type: 'REPLY', requestId: port.sent.at(-1).requestId, accepted: true, reason: '' });
    mockChrome.emitState(port, projects, { operation: { status: 'verify', message: '削除結果を確認中', total: projects.length, completed: 1 } });
  }, projects);
  assert.equal(await page.locator('#progress').isVisible(), true);
  assert.deepEqual(await page.locator('#progress').evaluate((element) => [element.value, element.max]), [1, projects.length]);
  assert.equal(await page.locator('#operation').textContent(), '削除結果を確認中');
  assert.equal(await page.locator('#refresh').isDisabled(), true);
  await page.evaluate(() => mockChrome.calls.ports[0].disconnect());
  await waitCount(page, '0 / 0 件選択');
  assert.equal(await page.locator('#projects input').count(), 0);
  assert.equal(await page.locator('#delete').isDisabled(), true);
  assert.equal(await page.locator('#refresh').isEnabled(), true);
  assert.match(await page.locator('#status').textContent(), /接続が終了/);
  assert.equal(await page.locator('#progress').isHidden(), true);
  assert.equal(await page.locator('#operation').textContent(), '');
  assert.equal(await page.locator('#select-all').isDisabled(), true);
  assert.equal(await page.locator('#clear-all').isDisabled(), true);
});

test('要求応答の確認期限を超えると通信を終了する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connect(t);
  await page.clock.install();
  await page.locator('#refresh').click();
  await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
  assert.match(await page.locator('#status').textContent(), /要求の応答を確認できません/);
  assert.equal(await page.evaluate(() => mockChrome.calls.ports[0].disconnected), true);
});

for (const [name, configure, message] of [
  ['タブ取得エラー', () => { mockChrome.runtimeError = 'タブ取得失敗'; }, 'タブ取得失敗'],
  ['異なるページ', () => { mockChrome.tab.url = 'https://chatgpt.com/'; }, 'プロジェクト一覧以外'],
  ['スクリプト注入エラー', () => { mockChrome.scriptError = '注入失敗'; }, '注入失敗'],
  ['接続エラー', () => { mockChrome.connectError = '接続失敗'; }, '接続失敗'],
]) {
  test(`初期接続の異常: ${name}`, { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const page = await pageFor(t, configure);
    await page.waitForFunction((message) => document.querySelector('#status').textContent.includes(message), message);
    assert.equal(await page.locator('#delete').isDisabled(), true);
    assert.equal(await page.locator('#refresh').isEnabled(), true);
    assert.equal(await page.locator('#projects input').count(), 0);
  });
}

test('タブの読み込み途中は待機し、完了通知後に接続し、監視を解除する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, () => { mockChrome.tab.status = 'loading'; });
  await page.waitForFunction(() => chrome.tabs.onUpdated.size === 1);
  assert.equal(await page.evaluate(() => mockChrome.calls.ports.length), 0);
  await page.evaluate(() => {
    chrome.tabs.onUpdated.emit(mockChrome.tabId + 1, { status: 'complete' }, { ...mockChrome.tab, status: 'complete' });
  });
  assert.equal(await page.evaluate(() => mockChrome.calls.ports.length), 0);
  await page.evaluate(() => {
    mockChrome.tab.status = 'complete';
    chrome.tabs.onUpdated.emit(mockChrome.tabId, { status: 'complete' }, mockChrome.tab);
  });
  await page.waitForFunction(() => mockChrome.calls.ports.length === 1);
  const result = await page.evaluate(() => ({ updated: chrome.tabs.onUpdated.size, removed: chrome.tabs.onRemoved.size, scripts: mockChrome.calls.scripts }));
  assert.equal(result.updated, 0);
  assert.equal(result.removed, 0);
  assert.deepEqual(result.scripts, [{ target: { tabId: 71 }, files: ['shared/protocol.js', 'content/dom.js', 'content/project-list.js', 'content/project-deletion.js', 'content/content.js'] }]);
});

test('タブ読み込み中の閉鎖でエラーになり、監視を解除する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, () => { mockChrome.tab.status = 'loading'; });
  await page.waitForFunction(() => chrome.tabs.onRemoved.size === 1);
  await page.evaluate(() => chrome.tabs.onRemoved.emit(mockChrome.tabId));
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('閉じられました'));
  assert.deepEqual(await page.evaluate(() => [chrome.tabs.onUpdated.size, chrome.tabs.onRemoved.size, mockChrome.calls.ports.length]), [0, 0, 0]);
});

test('初期接続後の状態通知が確認期限に届かない場合は通信を終了する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, null, undefined, true);
  await page.waitForFunction(() => mockChrome.calls.ports.length === 1);
  await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
  assert.match(await page.locator('#status').textContent(), /タブからの応答を確認できません/);
  assert.equal(await page.evaluate(() => mockChrome.calls.ports[0].disconnected), true);
  assert.equal(await page.locator('#refresh').isEnabled(), true);
});

test('一覧の取得結果が0件の場合は選択・削除を無効にする', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t);
  await page.waitForFunction(() => mockChrome.calls.ports.length === 1);
  await page.evaluate(() => mockChrome.emitState(mockChrome.calls.ports[0], []));
  await page.waitForFunction(() => !document.querySelector('#refresh').disabled);
  await waitCount(page, '0 / 0 件選択');
  for (const selector of ['#select-all', '#clear-all', '#delete']) {
    assert.equal(await page.locator(selector).isDisabled(), true);
  }
});


test('要求の受理応答だけが届いた場合も確認期限で通信を終了する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await connect(t);
  await page.clock.install();
  await page.locator('#refresh').click();
  await page.evaluate(() => {
    const port = mockChrome.calls.ports[0];
    port.onMessage.emit({ type: 'REPLY', requestId: port.sent.at(-1).requestId, accepted: true, reason: '' });
  });
  assert.equal(await page.locator('#refresh').isDisabled(), true);
  assert.equal(await page.locator('#delete').isDisabled(), true);
  await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
  assert.match(await page.locator('#status').textContent(), /要求の応答を確認できません/);
  assert.equal(await page.evaluate(() => mockChrome.calls.ports[0].disconnected), true);
  await waitCount(page, '0 / 0 件選択');
  assert.equal(await page.locator('#refresh').isEnabled(), true);
});
