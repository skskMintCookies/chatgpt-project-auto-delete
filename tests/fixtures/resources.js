function trackDomResources() {
  const observers = new Set();
  const timers = new Set();
  const listeners = new Map();
  const NativeObserver = MutationObserver;
  globalThis.MutationObserver = class extends NativeObserver {
    observe(...args) {
      super.observe(...args);
      observers.add(this);
    }
    disconnect() {
      super.disconnect();
      observers.delete(this);
    }
  };
  for (const [target, type] of [[document, 'input'], [window, 'popstate']]) {
    const active = new Set();
    listeners.set(type, active);
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = (event, listener, options) => {
      add(event, listener, options);
      if (event === type) active.add(listener);
    };
    target.removeEventListener = (event, listener, options) => {
      remove(event, listener, options);
      if (event === type) active.delete(listener);
    };
  }
  const schedule = globalThis.setTimeout.bind(globalThis);
  const cancel = globalThis.clearTimeout.bind(globalThis);
  globalThis.setTimeout = (callback, delay, ...args) => {
    const id = schedule((...values) => {
      timers.delete(id);
      callback(...values);
    }, delay, ...args);
    timers.add(id);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    cancel(id);
    timers.delete(id);
  };
  globalThis.domResources = () => ({
    observers: observers.size,
    input: listeners.get('input').size,
    popstate: listeners.get('popstate').size,
    timers: timers.size,
  });
}

const NO_DOM_RESOURCES = Object.freeze({ observers: 0, input: 0, popstate: 0, timers: 0 });

module.exports = { trackDomResources, NO_DOM_RESOURCES };
