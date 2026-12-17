const { test } = require('node:test');
const assert = require('node:assert/strict');
const { browserSuite, TEST_TIMEOUT_MS } = require('../fixtures/browser');
const pageFor = browserSuite();

test('一覧は同名を区別し、ロック行を除外し、対象0件も許容する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t);
  const result = await page.evaluate(() => {
    const list = projectAutoDelete.projectList;
    const snapshot = list.readProjectSnapshot();
    const result = { names: snapshot.rows.map((row) => row.name), distinct: !list.isSameProjectRow(snapshot.rows[0], snapshot.rows[1]), same: list.isSameProjectSnapshot(snapshot, list.readProjectSnapshot()) };
    fixture.reset([]);
    return { ...result, empty: list.readProjectSnapshot().rows.length };
  });
  assert.deepEqual(result, { names: ['同名', '同名', '別名'], distinct: true, same: true, empty: 0 });
});

const invalidCases = [
  ['一覧が非表示', 'document.querySelector("[data-projects-rows]").hidden = true', '一覧が表示されていません'],
  ['一覧が複数', 'const root = document.querySelector("[data-projects-rows]"); root.after(root.cloneNode(true))', '一意に特定'],
  ['ヘッダーなし', 'document.querySelector("header").remove()', '一覧ヘッダー'],
  ['検索欄なし', 'document.querySelector("input").remove()', '検索欄'],
  ['検索中', 'document.querySelector("input").value = "検索"', '検索条件'],
  ['読み込み途中', 'document.querySelector("[data-projects-rows]").replaceChildren()', '読み込み完了'],
  ['未知の直下要素', 'document.querySelector("[data-projects-rows]").append(document.createElement("div"))', '一覧の構造'],
  ['行の欠落', 'document.querySelector("[data-project-row-wrapper]").replaceChildren()', 'プロジェクト行'],
  ['操作ボタン欠落', 'document.querySelector("[aria-haspopup]").remove()', '未識別'],
  ['操作ボタン重複', 'const button = document.querySelector("[aria-haspopup]"); button.after(button.cloneNode(true))', '一意に特定'],
  ['識別属性欠落', 'document.querySelector("[aria-haspopup]").removeAttribute("id")', '識別属性'],
  ['名前不一致', 'document.querySelector("span").textContent = "変更"', 'プロジェクト名が一致しません'],
  ['ロック行なし', 'document.querySelector("[data-project-row-wrapper]").remove()', '既知の構造'],
  ['ロック行重複', 'fixture.add(null)', '既知の構造'],
];

for (const [name, mutation, message] of invalidCases) {
  test(`不正な一覧: ${name}`, { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const page = await pageFor(t);
    await page.evaluate(`(() => { ${mutation} })()`);
    await assert.rejects(page.evaluate(() => projectAutoDelete.projectList.readProjectSnapshot()), (error) => error.message.includes(message));
  });
}

test('追加、削除、並び順、DOM再作成、アカウント・利用者変更を検出する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t);
  const result = await page.evaluate(() => {
    const list = projectAutoDelete.projectList;
    const mutations = [
      () => fixture.add('追加'),
      () => document.querySelector('span').closest('[data-project-row-wrapper]').remove(),
      () => { const root = document.querySelector('[data-projects-rows]'); root.append(root.children[1]); },
      () => { const row = document.querySelector('span').parentElement; row.replaceWith(row.cloneNode(true)); },
      () => { document.documentElement.dataset.themeAccountId = 'other-account'; },
      () => { document.documentElement.dataset.themeUserId = 'other-user'; },
      () => { const root = document.querySelector('[data-projects-rows]'); root.replaceWith(root.cloneNode(true)); },
    ];
    return mutations.map((mutate) => {
      const before = list.readProjectSnapshot();
      mutate();
      const current = list.readProjectSnapshot();
      let rejected = false;
      try { list.verifyProjectSnapshot(before); } catch { rejected = true; }
      return !list.isSameProjectSnapshot(current, before) && rejected;
    });
  });
  assert.deepEqual(result, Array(7).fill(true));
});
