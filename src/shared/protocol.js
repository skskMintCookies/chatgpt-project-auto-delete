/**
 * 一覧と削除操作の状態、および実行コンテキスト間の通信契約。
 * @typedef {'idle' | 'loading' | 'ready' | 'error'} ListStatus
 * @typedef {'idle' | 'checking' | 'menu' | 'dialog' | 'verify' | 'completed' | 'failed' | 'unknown'} OperationStatus
 * @typedef {{id: string, name: string}} Project
 * @typedef {Object} ProjectListState
 * @property {ListStatus} status 一覧の状態
 * @property {string} message 表示文言
 * @property {string | null} revision 一覧の版。未取得・取得中・エラーではnull
 * @property {Project[]} projects 現在の一覧
 * @typedef {Object} OperationState
 * @property {OperationStatus} status 削除操作の状態
 * @property {string} message 表示文言
 * @property {number} completed 削除を確認した件数
 * @property {number} total 削除対象件数
 * @typedef {{type: 'SCAN', requestId: string}} ScanRequest
 * @typedef {{type: 'DELETE', requestId: string, revision: string, ids: string[]}} DeleteRequest
 * @typedef {ScanRequest | DeleteRequest} ProjectRequest
 * @typedef {{type: 'OPEN_PROJECTS_TAB'}} OpenProjectsTabRequest
 * @typedef {{tabId: number, error?: never} | {tabId?: never, error: string}} OpenProjectsTabResponse
 * @typedef {{type: 'STATE', list: ProjectListState, operation: OperationState}} StateMessage
 * @typedef {{type: 'REPLY', requestId: string, accepted: true, reason: ''}} AcceptedReplyMessage
 * @typedef {{type: 'REPLY', requestId: string, accepted: false, reason: string}} RejectedReplyMessage
 * @typedef {AcceptedReplyMessage | RejectedReplyMessage} ReplyMessage 正常な要求IDに対する応答
 */
// 同じページへの再注入では既存の通信定義を再利用する。
globalThis.projectAutoDelete ??= (() => {
  const PROJECTS_URL = 'https://chatgpt.com/projects';
  const LIST_STATUS = Object.freeze({
    IDLE: 'idle',
    LOADING: 'loading',
    READY: 'ready',
    ERROR: 'error',
  });
  const OPERATION_STATUS = Object.freeze({
    IDLE: 'idle',
    CHECKING: 'checking',
    MENU: 'menu',
    DIALOG: 'dialog',
    VERIFY: 'verify',
    COMPLETED: 'completed',
    FAILED: 'failed',
    UNKNOWN: 'unknown',
  });
  const MESSAGE_TYPE = Object.freeze({
    OPEN_PROJECTS_TAB: 'OPEN_PROJECTS_TAB',
    STATE: 'STATE',
    REPLY: 'REPLY',
    SCAN: 'SCAN',
    DELETE: 'DELETE',
  });
  /** @type {ReadonlySet<OperationStatus | undefined>} */
  const ACTIVE_STATUSES = new Set([
    OPERATION_STATUS.CHECKING,
    OPERATION_STATUS.MENU,
    OPERATION_STATUS.DIALOG,
    OPERATION_STATUS.VERIFY,
  ]);
  /** @param {string | undefined} value 対象タブのURL */
  function isProjectsUrl(value) {
    if (!value) {
      return false;
    }
    const url = new URL(value);
    const expected = new URL(PROJECTS_URL);
    return url.origin === expected.origin && url.pathname === expected.pathname;
  }
  /** @param {OperationStatus | undefined} status 削除処理の状態 */
  function isOperationActive(status) {
    return ACTIVE_STATUSES.has(status);
  }
  return {
    protocol: Object.freeze({
      PROJECTS_URL,
      LIST_STATUS,
      OPERATION_STATUS,
      MESSAGE_TYPE,
      PORT_NAME: 'project-manager',
      UI_TIMEOUT_MS: 15000,
      POPUP_PATH: 'popup/popup.html',
      isProjectsUrl,
      isOperationActive,
    }),
  };
})();
