const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extensionFixture, waitCount, confirmDeletion, TEST_TIMEOUT_MS } = require('../fixtures/browser');

test('実際の拡張機能: 一覧の読み込み、全選択・全解除、同名の個別選択、削除確認の取消し', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const { popup, projects } = await extensionFixture(t);
  assert.deepEqual(await popup.locator('#projects span').allTextContents(), ['同名', '同名', '別名']);
  const ids = await popup.locator('#projects input').evaluateAll((elements) => elements.map((element) => element.value));
  assert.equal(new Set(ids).size, 3);
  await popup.locator('#clear-all').click();
  await waitCount(popup, '0 / 3 件選択');
  assert.equal(await popup.locator('#delete').isDisabled(), true);
  await popup.locator('#projects input').nth(1).check();
  await waitCount(popup, '1 / 3 件選択');
  await confirmDeletion(popup, false);
  assert.deepEqual(await projects.evaluate(() => fixture.opened), []);
  await popup.locator('#select-all').click();
  await waitCount(popup, '3 / 3 件選択');
  await projects.evaluate(() => fixture.add('追加'));
  await waitCount(popup, '3 / 4 件選択');
  await popup.locator('#refresh').click();
  await waitCount(popup, '4 / 4 件選択');
});
