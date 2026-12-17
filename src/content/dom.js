(() => {
  const extension = globalThis.projectAutoDelete;
  if (extension.dom) {
    return;
  }
  const { UI_TIMEOUT_MS } = extension.protocol;
  const SELECTOR = Object.freeze({
    list: '[data-projects-rows="true"]',
    header: '[data-projects-header="true"]',
    wrapper: ':scope > [data-project-row-wrapper="true"]',
    row: ':scope > [data-project-row="true"]',
    action: 'button[aria-haspopup="menu"]',
    name: 'span.block.min-w-0.truncate.text-default',
    search: '#projects-index-search',
    menu: '[role="menu"]',
    item: '[role="menuitem"]',
    dialog: '[role="dialog"][aria-modal="true"]',
    submit: 'button[type="submit"]',
  });
  const LABEL = Object.freeze({
    locked: 'ロックされたチャット',
    actionSuffix: ' のプロジェクトアクション',
    deleteProject: 'プロジェクトを削除',
    dialogTitle: 'このプロジェクトを削除しますか？',
    confirmDelete: '完全に削除',
  });

  function isElementRendered(element) {
    return (
      element.isConnected &&
      !element.closest('[hidden],[inert]') &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === 'visible'
    );
  }

  function requireSingleElement(elements, description) {
    if (elements.length !== 1) {
      throw new Error(`${description}を一意に特定できません。`);
    }
    return elements[0];
  }
  // DOM変更の通知で条件を再評価し、確認期限で監視を終了する。
  function waitFor(read, description) {
    return new Promise((resolve, reject) => {
      let finished = false;
      const observer = new MutationObserver(check);
      const timeout = setTimeout(
        () => finish(new Error(`${description}を確認できませんでした。`)),
        UI_TIMEOUT_MS,
      );

      function finish(error, value) {
        if (finished) {
          return;
        }
        finished = true;
        observer.disconnect();
        document.removeEventListener('input', check);
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          resolve(value);
        }
      }

      function check() {
        try {
          const value = read();
          if (value) {
            finish(null, value);
          }
        } catch (error) {
          finish(error);
        }
      }
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      document.addEventListener('input', check);
      check();
    });
  }

  function getVisibleOverlays(selector) {
    return [...document.querySelectorAll(selector)].filter(isElementRendered);
  }
  extension.dom = Object.freeze({
    SELECTOR,
    LABEL,
    isElementRendered,
    requireSingleElement,
    waitFor,
    getVisibleOverlays,
  });
})();
