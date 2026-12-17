const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extensionFixture, waitCount, waitOperation, confirmDeletion, TEST_TIMEOUT_MS } = require('../fixtures/browser');

test('実際の拡張機能: 同名を含む複数対象を削除し、非選択の同名とロック行を残す', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const { popup, projects } = await extensionFixture(t);
  await popup.locator('#projects input').first().uncheck();
  await waitCount(popup, '2 / 3 件選択');
  await confirmDeletion(popup);
  await waitOperation(popup, '2 件の一覧からの削除を確認しました');
  await waitCount(popup, '0 / 1 件選択');
  const result = await projects.evaluate(() => ({ confirmed: fixture.confirmed, names: fixture.names(), locked: document.querySelector('[data-project-row-wrapper] button').textContent }));
  assert.deepEqual(result, { confirmed: ['fixture-project-2', 'fixture-project-3'], names: ['同名'], locked: 'ロックされたチャット' });
});

test('実際の拡張機能: 途中で誤った確認画面が出た場合、後続対象を確定しない', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const { popup, projects } = await extensionFixture(t);
  await projects.evaluate(() => { fixture.reset(['A', 'B', 'C']); fixture.failName = 'B'; });
  await popup.waitForFunction(() => document.querySelector('#projects span')?.textContent === 'A');
  await popup.locator('#select-all').click();
  await confirmDeletion(popup);
  await waitOperation(popup, '削除確定前に中止しました');
  const result = await projects.evaluate(() => ({ confirmed: fixture.confirmed, names: fixture.names() }));
  assert.deepEqual(result, { confirmed: ['fixture-project-1'], names: ['B', 'C'] });
  assert.match(await popup.locator('#operation').textContent(), /1\/3 件/);
});
