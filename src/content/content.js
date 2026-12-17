(() => {
  const extension = globalThis.projectAutoDelete;
  // ポップアップを開き直しても、進行中の処理とリスナーを再初期化しない。
  if (extension.contentInitialized) {
    return;
  }
  extension.contentInitialized = true;
  const { LIST_STATUS, OPERATION_STATUS, MESSAGE_TYPE, PORT_NAME, POPUP_PATH, isOperationActive } =
    extension.protocol;
  const { waitFor } = extension.dom;
  const {
    readProjectSnapshot,
    isSameProjectRow,
    isSameProjectContext,
    isSameProjectSnapshot,
    verifyProjectSnapshot,
  } = extension.projectList;
  const { deleteProject } = extension.projectDeletion;
  const ports = new Set();
  let snapshot = null;
  /** @type {ProjectListState} */
  let list = { status: LIST_STATUS.IDLE, message: '', revision: null, projects: [] };
  /** @type {OperationState} */
  let operation = { status: OPERATION_STATUS.IDLE, message: '', completed: 0, total: 0 };

  function sendMessage(port, message) {
    try {
      port.postMessage(message);
    } catch {
      ports.delete(port);
    }
  }

  function publishState() {
    for (const port of ports) {
      sendMessage(port, { type: MESSAGE_TYPE.STATE, list, operation });
    }
  }

  function setListState(next) {
    if (JSON.stringify(list) === JSON.stringify(next)) {
      return;
    }
    list = next;
    publishState();
  }

  function updateOperationState(patch) {
    operation = { ...operation, ...patch };
    publishState();
  }

  function updateProjectSnapshot(current) {
    if (snapshot && isSameProjectSnapshot(current, snapshot)) {
      return;
    }
    const previousRows = snapshot && isSameProjectContext(current, snapshot) ? snapshot.rows : [];
    snapshot = {
      ...current,
      revision: crypto.randomUUID(),
      rows: current.rows.map((row) => ({
        ...row,
        id: previousRows.find((item) => isSameProjectRow(row, item))?.id || crypto.randomUUID(),
      })),
    };
    setListState({
      status: LIST_STATUS.READY,
      message: `${snapshot.rows.length} 件のプロジェクトを取得しました。`,
      revision: snapshot.revision,
      projects: snapshot.rows.map(({ id, name }) => ({ id, name })),
    });
  }

  function invalidateProjectList(message) {
    snapshot = null;
    setListState({ status: LIST_STATUS.ERROR, message, revision: null, projects: [] });
  }

  function synchronizeProjectList() {
    if (isOperationActive(operation.status) || list.status === LIST_STATUS.LOADING) {
      return;
    }
    try {
      updateProjectSnapshot(readProjectSnapshot());
    } catch (error) {
      invalidateProjectList(error.message);
    }
  }

  async function loadProjectList() {
    setListState({
      status: LIST_STATUS.LOADING,
      message: 'プロジェクト一覧を取得しています。',
      revision: null,
      projects: [],
    });
    try {
      const current = await waitFor(() => {
        try {
          return readProjectSnapshot();
        } catch {
          return null;
        }
      }, '一覧の構造と読み込み完了');
      snapshot = null;
      updateProjectSnapshot(current);
    } catch (error) {
      try {
        readProjectSnapshot();
      } catch (detail) {
        invalidateProjectList(detail.message);
        return;
      }
      invalidateProjectList(error.message);
    }
  }

  async function runDeletion(expected, targets) {
    updateOperationState({
      status: OPERATION_STATUS.CHECKING,
      message: '削除対象を確認しています。',
      completed: 0,
      total: targets.length,
    });
    try {
      for (const target of targets) {
        expected = await deleteProject(expected, target, updateOperationState);
        updateProjectSnapshot(expected);
        updateOperationState({ status: OPERATION_STATUS.CHECKING, completed: operation.completed + 1 });
      }
      updateOperationState({
        status: OPERATION_STATUS.COMPLETED,
        message: `${operation.completed} 件の一覧からの削除を確認しました。`,
      });
    } catch (error) {
      const unknown = operation.status === OPERATION_STATUS.VERIFY;
      updateOperationState({
        status: unknown ? OPERATION_STATUS.UNKNOWN : OPERATION_STATUS.FAILED,
        message: `${operation.completed}/${operation.total} 件の一覧からの削除を確認。${unknown ? '直近の削除結果は未確認です。' : '削除確定前に中止しました。'} ${error.message}`,
      });
    } finally {
      synchronizeProjectList();
    }
  }
  /**
   * @param {chrome.runtime.Port} port 通信ポート
   * @param {ProjectRequest} message 正常な操作要求の契約（受信時には不正なデータも検査する）
   */
  function handleOperationRequest(port, message) {
    const reply = (accepted, reason = '') =>
      sendMessage(port, {
        type: MESSAGE_TYPE.REPLY,
        requestId: message?.requestId,
        accepted,
        reason,
      });
    if (typeof message?.requestId !== 'string') {
      reply(false, '要求IDがありません。');
      return;
    }
    if (isOperationActive(operation.status) || list.status === LIST_STATUS.LOADING) {
      reply(false, '別の処理を実行中です。');
      return;
    }
    if (message.type === MESSAGE_TYPE.SCAN) {
      reply(true);
      void loadProjectList();
      return;
    }
    if (message.type !== MESSAGE_TYPE.DELETE) {
      reply(false, '未定義の要求です。');
      return;
    }
    try {
      if (list.status !== LIST_STATUS.READY || !snapshot || message.revision !== snapshot.revision) {
        throw new Error('一覧が更新されています。対象を選択し直してください。');
      }
      if (
        !Array.isArray(message.ids) ||
        !message.ids.length ||
        message.ids.some((id) => typeof id !== 'string')
      ) {
        throw new Error('削除対象が指定されていません。');
      }
      const selected = new Set(message.ids);
      const targets = snapshot.rows.filter((row) => selected.has(row.id));
      if (targets.length !== selected.size || selected.size !== message.ids.length) {
        throw new Error('削除対象IDが不正です。');
      }
      verifyProjectSnapshot(snapshot);
      reply(true);
      void runDeletion(snapshot, targets);
    } catch (error) {
      reply(false, error.message);
      synchronizeProjectList();
    }
  }
  const observer = new MutationObserver(() => {
    if (ports.size) {
      synchronizeProjectList();
    }
  });
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PORT_NAME || port.sender?.url !== chrome.runtime.getURL(POPUP_PATH)) {
      return;
    }
    ports.add(port);
    port.onDisconnect.addListener(() => {
      ports.delete(port);
      if (!ports.size) {
        observer.disconnect();
        document.removeEventListener('input', synchronizeProjectList);
        window.removeEventListener('popstate', synchronizeProjectList);
      }
    });
    port.onMessage.addListener((message) => handleOperationRequest(port, message));
    if (ports.size === 1) {
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      document.addEventListener('input', synchronizeProjectList);
      window.addEventListener('popstate', synchronizeProjectList);
    }
    if (list.status === LIST_STATUS.IDLE) {
      void loadProjectList();
    } else {
      synchronizeProjectList();
    }
    sendMessage(port, { type: MESSAGE_TYPE.STATE, list, operation });
  });
})();
