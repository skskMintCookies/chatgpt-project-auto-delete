const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extensionFixture, waitCount, waitOperation, confirmDeletion, TEST_TIMEOUT_MS } = require('../fixtures/browser');

test('実際の拡張機能: 削除途中でポップアップを閉じ、再接続して処理を継続する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const { popup, projects, openPopup, context } = await extensionFixture(t);
  await projects.evaluate(() => { fixture.mode = PROJECT_MODE.DEFERRED; });
  await popup.locator('#clear-all').click();
  await popup.locator('#projects input').first().check();
  await confirmDeletion(popup);
  await projects.waitForFunction(() => !!fixture.pendingConfirm);
  assert.equal(await popup.locator('#refresh').isDisabled(), true);
  await popup.close();
  const reopened = await openPopup({ waitReady: false });
  await waitOperation(reopened, '削除結果を確認しています');
  assert.equal(await reopened.locator('#refresh').isDisabled(), true);
  assert.equal(await reopened.locator('#progress').isVisible(), true);
  assert.equal(context.pages().filter((page) => page.url() === projects.url()).length, 1);
  await projects.evaluate(() => fixture.pendingConfirm());
  await waitOperation(reopened, '1 件の一覧からの削除を確認しました');
  assert.deepEqual(await projects.evaluate(() => fixture.confirmed), ['fixture-project-1']);
  assert.equal(await reopened.locator('#refresh').isEnabled(), true);
});

test('実際の拡張機能: タブ閉鎖時の通信終了と同時タブ取得の直列化', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const { popup, projects, context } = await extensionFixture(t);
  await projects.close();
  await waitCount(popup, '0 / 0 件選択');
  await popup.waitForFunction(() => !document.querySelector('#refresh').disabled);
  const replies = await popup.evaluate(() => Promise.all(Array.from({ length: 3 }, () => chrome.runtime.sendMessage({ type: 'OPEN_PROJECTS_TAB' }))));
  assert.ok(replies.every((reply) => Number.isInteger(reply.tabId) && reply.tabId === replies[0].tabId));
  await popup.locator('#refresh').click();
  await waitCount(popup, '3 / 3 件選択');
  assert.equal(context.pages().filter((page) => page.url() === 'https://chatgpt.com/projects').length, 1);
});
