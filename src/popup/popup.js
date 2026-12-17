const { PORT_NAME, UI_TIMEOUT_MS, LIST_STATUS, MESSAGE_TYPE, isProjectsUrl, isOperationActive } =
  globalThis.projectAutoDelete.protocol;
const CONTENT_SCRIPT_FILES = Object.freeze([
  'shared/protocol.js',
  'content/dom.js',
  'content/project-list.js',
  'content/project-deletion.js',
  'content/content.js',
]);
const ui = Object.fromEntries(
  [
    'refresh',
    'show-tab',
    'status',
    'operation',
    'notice',
    'progress',
    'count',
    'select-all',
    'clear-all',
    'projects',
    'delete',
  ].map((id) => [id, document.getElementById(id)]),
);
let tabId = null;
let port = null;
/** @type {StateMessage | null} */
let state = null;
let pending = null;
let connecting = false;
let selectOnNextReady = true;
let renderedRevision = null;
const selected = new Set();

function isBusy() {
  return (
    connecting ||
    !!pending ||
    state?.list.status === LIST_STATUS.LOADING ||
    isOperationActive(state?.operation.status)
  );
}

function isReadyForSelection() {
  return !!port && !isBusy() && state?.list.status === LIST_STATUS.READY;
}

function updateControls() {
  const total = state?.list.projects.length ?? 0;
  ui.count.textContent = `${selected.size} / ${total} 件選択`;
  ui.refresh.disabled = isBusy();
  ui['select-all'].disabled = !isReadyForSelection() || total === 0;
  ui['clear-all'].disabled = !isReadyForSelection() || total === 0;
  ui.delete.disabled = !isReadyForSelection() || selected.size === 0;
  for (const input of ui.projects.querySelectorAll('input')) {
    input.disabled = !isReadyForSelection();
    input.checked = selected.has(input.value);
  }
}

function renderState(next) {
  state = next;
  if (next.list.status === LIST_STATUS.READY && selectOnNextReady) {
    selected.clear();
    for (const project of next.list.projects) {
      selected.add(project.id);
    }
    selectOnNextReady = false;
  }
  const current = new Set(next.list.projects.map((project) => project.id));
  for (const id of selected) {
    if (!current.has(id)) {
      selected.delete(id);
    }
  }
  ui.status.textContent = next.list.message || '待機中です。';
  ui.operation.textContent = next.operation.message;
  ui.progress.hidden = !isOperationActive(next.operation.status);
  if (!ui.progress.hidden) {
    ui.progress.max = next.operation.total;
    ui.progress.value = next.operation.completed;
  }
  if (renderedRevision !== next.list.revision) {
    renderedRevision = next.list.revision;
    ui.projects.replaceChildren();
    for (const project of next.list.projects) {
      const label = document.createElement('label');
      label.className = 'project';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = project.id;
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          selected.add(project.id);
        } else {
          selected.delete(project.id);
        }
        updateControls();
      });
      const name = document.createElement('span');
      name.textContent = project.name;
      label.append(checkbox, name);
      ui.projects.append(label);
    }
  }
  updateControls();
}
// 受理応答と状態通知がそろうまで次の要求を禁止する。

function clearPending() {
  if (pending) {
    clearTimeout(pending.timeout);
  }
  pending = null;
}

function reportError(error) {
  clearPending();
  state = null;
  selected.clear();
  renderedRevision = null;
  ui.projects.replaceChildren();
  ui.status.textContent = error.message;
  ui.operation.textContent = '';
  ui.progress.hidden = true;
  updateControls();
}

function waitForTab(id) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const timeout = setTimeout(
      () => finish(new Error('ChatGPT タブの読み込み完了を確認できませんでした。')),
      UI_TIMEOUT_MS,
    );

    function finish(error) {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    }

    function check(tab) {
      if (tab.status !== 'complete') {
        return;
      }
      if (!isProjectsUrl(tab.url)) {
        finish(new Error('プロジェクト一覧以外のページが表示されています。'));
      } else {
        finish();
      }
    }

    function onUpdated(updatedId, change, tab) {
      if (updatedId === id && change.status === 'complete') {
        check(tab);
      }
    }

    function onRemoved(removedId) {
      if (removedId === id) {
        finish(new Error('ChatGPT タブが閉じられました。'));
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    chrome.tabs.get(id).then(check, finish);
  });
}

function disconnectFromProjectTab(current, message) {
  if (port !== current) {
    return;
  }
  port = null;
  current.disconnect();
  connecting = false;
  reportError(new Error(message));
}
/** @param {StateMessage | ReplyMessage} message 受信した状態または応答 */
function handleReceivedMessage(message) {
  if (message.type === MESSAGE_TYPE.STATE) {
    if (pending?.accepted) {
      clearPending();
    }
    renderState(message);
  } else if (message.type === MESSAGE_TYPE.REPLY && pending?.id === message.requestId) {
    if (message.accepted) {
      pending.accepted = true;
    } else {
      if (pending.type === MESSAGE_TYPE.SCAN) {
        selectOnNextReady = false;
      }
      clearPending();
      ui.notice.textContent = message.reason;
      updateControls();
    }
  }
}

async function connectToProjectTab() {
  if (connecting || port) {
    return;
  }
  connecting = true;
  selectOnNextReady = true;
  ui.notice.textContent = '';
  updateControls();
  try {
    /** @type {OpenProjectsTabResponse} */
    const response = await chrome.runtime.sendMessage({ type: MESSAGE_TYPE.OPEN_PROJECTS_TAB });
    if (response.error) {
      throw new Error(response.error);
    }
    tabId = response.tabId;
    ui['show-tab'].disabled = false;
    await waitForTab(tabId);
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
    const current = chrome.tabs.connect(tabId, { name: PORT_NAME, frameId: 0 });
    port = current;
    const timeout = setTimeout(
      () => disconnectFromProjectTab(current, 'ChatGPT タブからの応答を確認できませんでした。'),
      UI_TIMEOUT_MS,
    );
    current.onMessage.addListener((message) => {
      if (port !== current) {
        return;
      }
      clearTimeout(timeout);
      connecting = false;
      handleReceivedMessage(message);
    });
    current.onDisconnect.addListener(() => {
      clearTimeout(timeout);
      disconnectFromProjectTab(
        current,
        chrome.runtime.lastError?.message || 'ChatGPT タブとの接続が終了しました。',
      );
    });
  } catch (error) {
    connecting = false;
    reportError(error);
  }
}

function sendOperationRequest(type, payload = {}) {
  if (!port || isBusy()) {
    return;
  }
  const current = port;
  const id = crypto.randomUUID();
  ui.notice.textContent = '';
  pending = {
    id,
    type,
    accepted: false,
    timeout: setTimeout(
      () => disconnectFromProjectTab(current, '要求の応答を確認できませんでした。'),
      UI_TIMEOUT_MS,
    ),
  };
  updateControls();
  try {
    current.postMessage({ type, requestId: id, ...payload });
  } catch (error) {
    disconnectFromProjectTab(current, error.message);
  }
}

function selectAll(checked) {
  if (!isReadyForSelection()) {
    return;
  }
  selected.clear();
  if (checked) {
    for (const project of state.list.projects) {
      selected.add(project.id);
    }
  }
  updateControls();
}
ui['select-all'].addEventListener('click', () => selectAll(true));
ui['clear-all'].addEventListener('click', () => selectAll(false));
ui.refresh.addEventListener('click', () => {
  if (port) {
    selectOnNextReady = true;
    sendOperationRequest(MESSAGE_TYPE.SCAN);
  } else {
    void connectToProjectTab();
  }
});
ui['show-tab'].addEventListener('click', async () => {
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch (error) {
    ui.notice.textContent = error.message;
  }
});
ui.delete.addEventListener('click', () => {
  if (!isReadyForSelection() || !selected.size) {
    return;
  }
  const targets = state.list.projects.filter((project) => selected.has(project.id));
  const revision = state.list.revision;
  if (
    !window.confirm(
      `${targets.length} 件のプロジェクトを完全に削除します。元に戻せません。\n${targets.map((project) => project.name).join('\n')}\n続行しますか？`,
    )
  ) {
    return;
  }
  sendOperationRequest(MESSAGE_TYPE.DELETE, { revision, ids: targets.map((project) => project.id) });
});
void connectToProjectTab();
