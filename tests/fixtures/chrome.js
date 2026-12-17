(() => {
  function event() {
    const listeners = new Set();
    return {
      addListener: (listener) => listeners.add(listener),
      removeListener: (listener) => listeners.delete(listener),
      emit: (...args) => { for (const listener of [...listeners]) listener(...args); },
      get size() { return listeners.size; },
    };
  }
  const popupUrl = 'chrome-extension://fixture/popup/popup.html';
  const projectsUrl = 'https://chatgpt.com/projects';
  const portName = 'project-manager';
  const tabId = 71;
  let sequence = 0;
  const calls = { runtime: [], scripts: [], tabs: [], windows: [], ports: [] };
  function makePort(name = portName, url = popupUrl) {
    const port = {
      name, sender: { url }, onMessage: event(), onDisconnect: event(), sent: [], disconnected: false,
      postMessage(message) {
        if (port.disconnected) throw new Error('通信は終了しています。');
        port.sent.push(structuredClone(message));
      },
      disconnect() {
        if (!port.disconnected) {
          port.disconnected = true;
          port.onDisconnect.emit();
        }
      },
    };
    calls.ports.push(port);
    return port;
  }
  const mock = {
    calls, popupUrl, makePort, tabId,
    tab: { id: tabId, status: 'complete', url: projectsUrl, windowId: 19 },
    runtimeError: null, scriptError: null,
    connectError: null,
  };
  globalThis.chrome = {
    runtime: {
      onConnect: event(), getURL: (path) => `chrome-extension://fixture/${path}`,
      async sendMessage(message) {
        calls.runtime.push(message);
        return mock.runtimeError ? { error: mock.runtimeError } : { tabId };
      },
    },
    scripting: { async executeScript(options) {
      calls.scripts.push(options);
      if (mock.scriptError) throw new Error(mock.scriptError);
    } },
    tabs: {
      onUpdated: event(), onRemoved: event(),
      async get() { return mock.tab; },
      connect(id, options) {
        calls.tabs.push({ id, options });
        if (mock.connectError) throw new Error(mock.connectError);
        return makePort(options.name);
      },
      async update(id, options) { calls.tabs.push({ id, options }); return mock.tab; },
    },
    windows: { async update(id, options) { calls.windows.push({ id, options }); } },
  };
  mock.connect = (name, url) => {
    const port = makePort(name, url);
    chrome.runtime.onConnect.emit(port);
    return port;
  };
  mock.state = (port) => port.sent.filter((message) => message.type === 'STATE').at(-1);
  mock.reply = (port, requestId) => port.sent.find((message) => message.type === 'REPLY' && message.requestId === requestId);
  mock.emitState = (port, projects, options = {}) => {
    const list = { status: 'ready', message: `${projects.length} 件`, revision: 'fixture-revision', projects, ...options.list };
    const operation = { status: 'idle', message: '', completed: 0, total: 0, ...options.operation };
    port.onMessage.emit({ type: 'STATE', list, operation });
  };
  Object.defineProperty(crypto, 'randomUUID', { value: () => `fixture-id-${++sequence}`, configurable: true });
  globalThis.mockChrome = mock;
})();
