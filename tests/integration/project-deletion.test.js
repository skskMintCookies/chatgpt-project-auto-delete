const { test } = require('node:test');
const assert = require('node:assert/strict');
const { browserSuite, TEST_TIMEOUT_MS } = require('../fixtures/browser');
const { PROJECT_DELETION_FILES } = require('../fixtures/source');
const { PROJECT_MODE } = require('../fixtures/projects');
const pageFor = browserSuite();

async function begin(page, mode) {
  await page.evaluate((mode) => {
    fixture.mode = mode;
    const snapshot = projectAutoDelete.projectList.readProjectSnapshot();
    const states = [];
    globalThis.deletionResult = projectAutoDelete.projectDeletion.deleteProject(snapshot, snapshot.rows[1], (state) => states.push(state.status)).then(
      (remaining) => ({ names: remaining.rows.map((row) => row.name), states, confirmed: fixture.confirmed, actual: fixture.names() }),
      (error) => ({ error: error.message, states, confirmed: fixture.confirmed, actual: fixture.names() }),
    );
  }, mode);
}

test('同名の2件目だけを削除し、状態遷移と残存ノードを検証する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, PROJECT_DELETION_FILES);
  await begin(page, PROJECT_MODE.NORMAL);
  assert.deepEqual(await page.evaluate(() => deletionResult), {
    names: ['同名', '別名'], states: ['menu', 'dialog', 'verify'], confirmed: ['fixture-project-2'], actual: ['同名', '別名'],
  });
});

for (const [mode, message, states, confirmed] of [
  [PROJECT_MODE.WRONG_MENU, '対象プロジェクトの操作メニュー', ['menu'], false],
  [PROJECT_MODE.MISSING_ITEM, 'プロジェクト削除項目', ['menu'], false],
  [PROJECT_MODE.DISABLED_ITEM, '削除項目が無効', ['menu'], false],
  [PROJECT_MODE.WRONG_TITLE, 'タイトルが一致しません', ['menu', 'dialog'], false],
  [PROJECT_MODE.DISABLED_SUBMIT, '削除確定ボタンを実行できません', ['menu', 'dialog'], false],
  [PROJECT_MODE.NO_REMOVAL, '削除後の一覧更新', ['menu', 'dialog', 'verify'], true],
  [PROJECT_MODE.EXTRA_REMOVAL, '削除後の一覧更新', ['menu', 'dialog', 'verify'], true],
]) {
  test(`削除処理の異常: ${mode}`, { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const page = await pageFor(t, PROJECT_DELETION_FILES);
    await page.clock.install();
    await begin(page, mode);
    await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
    const result = await page.evaluate(() => deletionResult);
    assert.ok(result.error?.includes(message), result.error ?? '削除処理が拒否されませんでした。');
    assert.deepEqual(result.states, states);
    assert.deepEqual(result.confirmed, confirmed ? ['fixture-project-2'] : []);
    if (!confirmed || mode === PROJECT_MODE.NO_REMOVAL) assert.deepEqual(result.actual, ['同名', '同名', '別名']);
    if (mode === PROJECT_MODE.EXTRA_REMOVAL) assert.deepEqual(result.actual, ['別名']);
  });
}

for (const [name, mutation, message] of [
  ['他のメニュー', 'const overlay = document.createElement("div"); overlay.setAttribute("role", "menu"); overlay.textContent = "別メニュー"; document.body.append(overlay)', '別のメニュー'],
  ['無効ボタン', 'document.querySelector("[aria-haspopup]").disabled = true', '操作ボタンを実行できません'],
  ['一覧変更', 'fixture.add("追加")', '選択後に一覧が変更'],
]) {
  test(`削除開始前の拒否: ${name}`, { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const page = await pageFor(t, PROJECT_DELETION_FILES);
    await page.evaluate(() => { globalThis.expected = projectAutoDelete.projectList.readProjectSnapshot(); });
    await page.evaluate(`(() => { ${mutation} })()`);
    await assert.rejects(page.evaluate(() => projectAutoDelete.projectDeletion.deleteProject(expected, expected.rows[0], () => {})), (error) => error.message.includes(message));
    assert.deepEqual(await page.evaluate(() => fixture.confirmed), []);
    assert.deepEqual(await page.evaluate(() => fixture.opened), []);
  });
}


for (const [mode, message, states, changed] of [
  [PROJECT_MODE.DUPLICATE_ITEM, 'プロジェクト削除項目を一意に特定', ['menu'], false],
  [PROJECT_MODE.DUPLICATE_SUBMIT, '削除確定ボタンを一意に特定', ['menu', 'dialog'], false],
  [PROJECT_MODE.CHANGED_AFTER_MENU, '選択後に一覧が変更', ['menu'], true],
  [PROJECT_MODE.CHANGED_AFTER_DIALOG, '選択後に一覧が変更', ['menu', 'dialog'], true],
]) {
  test(`削除確定前に中止する: ${mode}`, { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const page = await pageFor(t, PROJECT_DELETION_FILES);
    await page.clock.install();
    await begin(page, mode);
    await page.clock.fastForward(await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS));
    const result = await page.evaluate(() => deletionResult);
    assert.ok(result.error?.includes(message), result.error ?? '削除処理が拒否されませんでした。');
    assert.deepEqual(result.states, states);
    assert.deepEqual(result.confirmed, []);
    const names = ['同名', '同名', '別名'];
    if (changed) names.push('操作中の追加');
    assert.deepEqual(result.actual, names);
  });
}
