(() => {
  const extension = globalThis.projectAutoDelete;
  if (extension.projectList) {
    return;
  }
  const { SELECTOR, LABEL, isElementRendered, requireSingleElement } = extension.dom;
  /** 一覧の既知の構造と表示対象を検証し、DOM参照を取得する。 */
  function readProjectSnapshot() {
    const roots = [...document.querySelectorAll(SELECTOR.list)].filter(isElementRendered);
    if (!roots.length) {
      throw new Error('プロジェクト一覧が表示されていません。');
    }
    const root = requireSingleElement(roots, 'プロジェクト一覧');
    const main = root.closest('main');
    if (!main || main.querySelectorAll(SELECTOR.header).length !== 1) {
      throw new Error('一覧ヘッダーを確認できません。');
    }
    const search = requireSingleElement([...main.querySelectorAll(SELECTOR.search)], '検索欄');
    if (search.value) {
      throw new Error('ChatGPT の検索条件を解除してください。');
    }
    const wrappers = [...root.querySelectorAll(SELECTOR.wrapper)];
    if (!wrappers.length || wrappers.length !== root.children.length) {
      throw new Error('一覧の構造または読み込み完了を確認できません。');
    }
    const rows = [];
    let lockedCount = 0;
    for (const wrapper of wrappers) {
      const row = requireSingleElement([...wrapper.querySelectorAll(SELECTOR.row)], 'プロジェクト行');
      const buttons = [...row.querySelectorAll(SELECTOR.action)];
      if (!buttons.length) {
        const controls = [...row.querySelectorAll('button')];
        if (
          controls.length === 1 &&
          controls[0].textContent.trim() === LABEL.locked &&
          !controls[0].hasAttribute('aria-label') &&
          row.textContent.trim() === LABEL.locked
        ) {
          lockedCount += 1;
          continue;
        }
        throw new Error('操作ボタンのない未識別のプロジェクト行があります。');
      }
      const button = requireSingleElement(buttons, 'プロジェクト操作ボタン');
      const label = button.getAttribute('aria-label');
      if (!label?.endsWith(LABEL.actionSuffix) || !button.id) {
        throw new Error('プロジェクトの識別属性が想定と異なります。');
      }
      const name = label.slice(0, -LABEL.actionSuffix.length);
      const nameElement = requireSingleElement(
        [...row.querySelectorAll(SELECTOR.name)],
        'プロジェクト名',
      );
      if (!name || nameElement.textContent.trim() !== name.trim()) {
        throw new Error('プロジェクト名が一致しません。');
      }
      rows.push({ row, button, name });
    }
    if (lockedCount !== 1) {
      throw new Error('一覧の既知の構造を確認できません。');
    }
    return {
      root,
      account: document.documentElement.dataset.themeAccountId,
      user: document.documentElement.dataset.themeUserId,
      rows,
    };
  }
  // 同名のプロジェクトを区別するため、DOMノードの同一性も比較する。
  function isSameProjectRow(a, b) {
    return a.row === b.row && a.button === b.button && a.name === b.name;
  }

  function isSameProjectContext(a, b) {
    return a.root === b.root && a.account === b.account && a.user === b.user;
  }

  function isSameProjectSnapshot(actual, expected) {
    return (
      isSameProjectContext(actual, expected) &&
      actual.rows.length === expected.rows.length &&
      actual.rows.every((row, index) => isSameProjectRow(row, expected.rows[index]))
    );
  }

  function verifyProjectSnapshot(expected) {
    const current = readProjectSnapshot();
    if (!isSameProjectSnapshot(current, expected)) {
      throw new Error('選択後に一覧が変更されました。再取得してください。');
    }
  }
  extension.projectList = Object.freeze({
    readProjectSnapshot,
    isSameProjectRow,
    isSameProjectContext,
    isSameProjectSnapshot,
    verifyProjectSnapshot,
  });
})();
