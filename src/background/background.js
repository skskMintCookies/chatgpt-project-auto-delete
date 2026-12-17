importScripts('../shared/protocol.js');
const { PROJECTS_URL, MESSAGE_TYPE, POPUP_PATH, isProjectsUrl } =
  globalThis.projectAutoDelete.protocol;
const TAB_KEY = 'projectsTabId';
const TAB_LOCK = 'projects-tab';
// タブ取得と作成を同一のWeb Locks排他区間で直列化する。

async function getProjectsTab() {
  return navigator.locks.request(TAB_LOCK, async () => {
    const stored = await chrome.storage.session.get(TAB_KEY);
    if (Number.isInteger(stored[TAB_KEY])) {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((item) => item.id === stored[TAB_KEY]);
      if (tab && isProjectsUrl(tab.pendingUrl || tab.url)) {
        return tab.id;
      }
    }
    const tab = await chrome.tabs.create({ url: PROJECTS_URL, active: false });
    await chrome.storage.session.set({ [TAB_KEY]: tab.id });
    return tab.id;
  });
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (
    message?.type !== MESSAGE_TYPE.OPEN_PROJECTS_TAB ||
    sender.url !== chrome.runtime.getURL(POPUP_PATH)
  ) {
    return false;
  }
  getProjectsTab().then(
    (tabId) => respond({ tabId }),
    (error) => respond({ error: error.message }),
  );
  return true;
});
