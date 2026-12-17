(() => {
  const extension = globalThis.projectAutoDelete;
  if (extension.projectDeletion) {
    return;
  }
  const { OPERATION_STATUS } = extension.protocol;
  const { SELECTOR, LABEL, isElementRendered, requireSingleElement, waitFor, getVisibleOverlays } =
    extension.dom;
  const { readProjectSnapshot, isSameProjectSnapshot, verifyProjectSnapshot } = extension.projectList;

  function findAssociatedMenu(button) {
    if (button.getAttribute('aria-expanded') !== 'true') {
      return null;
    }
    const controlledId = button.getAttribute('aria-controls');
    const candidates = getVisibleOverlays(SELECTOR.menu);
    if (!candidates.length) {
      return null;
    }
    const menu = requireSingleElement(candidates, '操作メニュー');
    const labels = (menu.getAttribute('aria-labelledby') || '').split(/\s+/);
    return (controlledId && menu.id === controlledId) || labels.includes(button.id) ? menu : null;
  }
  /** 対象の同一性を各操作前に検証し、削除後の一覧を返す。 */
  async function deleteProject(expected, target, updateOperationState) {
    verifyProjectSnapshot(expected);
    if (getVisibleOverlays(SELECTOR.menu).length || getVisibleOverlays(SELECTOR.dialog).length) {
      throw new Error('別のメニューまたはダイアログが開いています。');
    }
    if (
      target.button.disabled ||
      target.button.getAttribute('aria-disabled') === 'true' ||
      target.button.getAttribute('aria-expanded') !== 'false'
    ) {
      throw new Error('操作ボタンを実行できません。');
    }
    updateOperationState({
      status: OPERATION_STATUS.MENU,
      message: `「${target.name}」の操作メニューを開いています。`,
    });
    target.button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    const menu = await waitFor(
      () => findAssociatedMenu(target.button),
      '対象プロジェクトの操作メニュー',
    );
    const item = requireSingleElement(
      [...menu.querySelectorAll(SELECTOR.item)].filter(
        (element) => isElementRendered(element) && element.textContent.trim() === LABEL.deleteProject,
      ),
      'プロジェクト削除項目',
    );
    if (item.getAttribute('aria-disabled') === 'true' || item.hasAttribute('data-disabled')) {
      throw new Error('プロジェクト削除項目が無効です。');
    }
    if (findAssociatedMenu(target.button) !== menu || getVisibleOverlays(SELECTOR.dialog).length) {
      throw new Error('対象メニューが変更されました。');
    }
    verifyProjectSnapshot(expected);
    updateOperationState({
      status: OPERATION_STATUS.DIALOG,
      message: `「${target.name}」の削除確認を検証しています。`,
    });
    item.click();
    const dialog = await waitFor(() => {
      const dialogs = getVisibleOverlays(SELECTOR.dialog);
      if (!dialogs.length) {
        return null;
      }
      const current = requireSingleElement(dialogs, '削除確認ダイアログ');
      const title = document.getElementById(current.getAttribute('aria-labelledby'));
      if (!title || !current.contains(title) || title.textContent.trim() !== LABEL.dialogTitle) {
        throw new Error('削除確認ダイアログのタイトルが一致しません。');
      }
      return current;
    }, '削除確認ダイアログ');
    const submit = requireSingleElement(
      [...dialog.querySelectorAll(SELECTOR.submit)].filter(
        (button) => isElementRendered(button) && button.textContent.trim() === LABEL.confirmDelete,
      ),
      '削除確定ボタン',
    );
    verifyProjectSnapshot(expected);
    if (
      submit.disabled ||
      submit.getAttribute('aria-disabled') === 'true' ||
      getVisibleOverlays(SELECTOR.dialog).length !== 1 ||
      getVisibleOverlays(SELECTOR.dialog)[0] !== dialog
    ) {
      throw new Error('削除確定ボタンを実行できません。');
    }
    const remaining = { ...expected, rows: expected.rows.filter((row) => row !== target) };
    updateOperationState({
      status: OPERATION_STATUS.VERIFY,
      message: `「${target.name}」の削除結果を確認しています。`,
    });
    // 確定操作後に検証が失敗した場合は、削除結果未確認として扱う。
    submit.click();
    await waitFor(() => {
      if (isElementRendered(dialog) || target.row.isConnected) {
        return null;
      }
      try {
        return isSameProjectSnapshot(readProjectSnapshot(), remaining) ? remaining : null;
      } catch {
        return null;
      }
    }, '削除後の一覧更新');
    return remaining;
  }
  extension.projectDeletion = Object.freeze({ deleteProject });
})();
