const PROJECT_MODE = Object.freeze({
  NORMAL: 'normal',
  WRONG_MENU: 'wrongMenu',
  MISSING_ITEM: 'missingItem',
  DISABLED_ITEM: 'disabledItem',
  WRONG_TITLE: 'wrongTitle',
  DISABLED_SUBMIT: 'disabledSubmit',
  NO_REMOVAL: 'noRemoval',
  EXTRA_REMOVAL: 'extraRemoval',
  DEFERRED: 'deferred',
  DUPLICATE_ITEM: 'duplicateItem',
  DUPLICATE_SUBMIT: 'duplicateSubmit',
  CHANGED_AFTER_MENU: 'changedAfterMenu',
  CHANGED_AFTER_DIALOG: 'changedAfterDialog',
});
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PROJECT_MODE };
} else (() => {
  const root = document.querySelector('[data-projects-rows]');
  let sequence = 0;
  const fixture = {
    mode: PROJECT_MODE.NORMAL,
    failName: null,
    opened: [],
    confirmed: [],
    pendingConfirm: null,
    add(name) {
      const wrapper = document.createElement('div');
      wrapper.dataset.projectRowWrapper = 'true';
      const row = document.createElement('div');
      row.dataset.projectRow = 'true';
      wrapper.append(row);
      if (name === null) {
        const locked = document.createElement('button');
        locked.textContent = 'ロックされたチャット';
        row.append(locked);
      } else {
        const label = document.createElement('span');
        label.className = 'block min-w-0 truncate text-default';
        label.textContent = name;
        const button = document.createElement('button');
        const id = `fixture-project-${++sequence}`;
        button.id = id;
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-label', `${name} のプロジェクトアクション`);
        button.setAttribute('aria-expanded', 'false');
        button.textContent = '操作';
        button.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            fixture.opened.push(id);
            openMenu(wrapper, button, name);
          }
        });
        row.append(label, button);
      }
      root.append(wrapper);
      return wrapper;
    },
    reset(names) {
      root.replaceChildren();
      sequence = 0;
      fixture.mode = PROJECT_MODE.NORMAL;
      fixture.failName = null;
      fixture.opened.length = 0;
      fixture.confirmed.length = 0;
      fixture.pendingConfirm = null;
      document.querySelectorAll('[role="menu"],[role="dialog"]').forEach((node) => node.remove());
      fixture.add(null);
      names.forEach((name) => fixture.add(name));
    },
    names() {
      return [...root.querySelectorAll('span')].map((node) => node.textContent);
    },
  };

  function openMenu(wrapper, button, name) {
    const mode = fixture.failName === name ? PROJECT_MODE.WRONG_TITLE : fixture.mode;
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.id = 'fixture-menu';
    menu.setAttribute('aria-labelledby', mode === PROJECT_MODE.WRONG_MENU ? 'other-button' : button.id);
    button.setAttribute('aria-expanded', 'true');
    if (mode !== PROJECT_MODE.WRONG_MENU) button.setAttribute('aria-controls', menu.id);
    const item = document.createElement('button');
    item.setAttribute('role', 'menuitem');
    item.textContent = mode === PROJECT_MODE.MISSING_ITEM ? '別の操作' : 'プロジェクトを削除';
    if (mode === PROJECT_MODE.DISABLED_ITEM) item.setAttribute('aria-disabled', 'true');
    item.addEventListener('click', () => {
      menu.remove();
      button.setAttribute('aria-expanded', 'false');
      openDialog(wrapper, button, mode);
    });
    menu.append(item);
    if (mode === PROJECT_MODE.DUPLICATE_ITEM) menu.append(item.cloneNode(true));
    document.body.append(menu);
    if (mode === PROJECT_MODE.CHANGED_AFTER_MENU) fixture.add('操作中の追加');
  }

  function openDialog(wrapper, button, mode) {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fixture-title');
    const title = document.createElement('h2');
    title.id = 'fixture-title';
    title.textContent = mode === PROJECT_MODE.WRONG_TITLE ? '異なる確認画面' : 'このプロジェクトを削除しますか？';
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = '完全に削除';
    submit.disabled = mode === PROJECT_MODE.DISABLED_SUBMIT;
    submit.addEventListener('click', () => {
      fixture.confirmed.push(button.id);
      const finish = () => {
        if (mode !== PROJECT_MODE.NO_REMOVAL) wrapper.remove();
        if (mode === PROJECT_MODE.EXTRA_REMOVAL) root.querySelector('span')?.closest('[data-project-row-wrapper]').remove();
        dialog.remove();
      };
      if (mode === PROJECT_MODE.DEFERRED) fixture.pendingConfirm = finish;
      else finish();
    });
    dialog.append(title, submit);
    if (mode === PROJECT_MODE.DUPLICATE_SUBMIT) dialog.append(submit.cloneNode(true));
    document.body.append(dialog);
    if (mode === PROJECT_MODE.CHANGED_AFTER_DIALOG) fixture.add('操作中の追加');
  }

  globalThis.fixture = fixture;
  fixture.reset(['同名', '同名', '別名']);
})();
