const { test } = require('node:test');
const assert = require('node:assert/strict');
const { browserSuite, TEST_TIMEOUT_MS } = require('../fixtures/browser');
const { trackDomResources, NO_DOM_RESOURCES } = require('../fixtures/resources');
const pageFor = browserSuite();

test('表示状態、非表示の祖先、非接続ノードを区別する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t);
  const results = await page.evaluate(() => {
    const { isElementRendered } = projectAutoDelete.dom;
    const parent = document.createElement('div');
    const element = document.createElement('button');
    parent.append(element);
    document.body.append(parent);
    const results = [isElementRendered(element)];
    for (const attribute of ['hidden', 'inert']) {
      parent.setAttribute(attribute, '');
      results.push(isElementRendered(element));
      parent.removeAttribute(attribute);
    }
    element.style.visibility = 'hidden';
    results.push(isElementRendered(element));
    element.style.visibility = 'visible';
    parent.style.display = 'none';
    results.push(isElementRendered(element));
    parent.remove();
    results.push(isElementRendered(element));
    return results;
  });
  assert.deepEqual(results, [true, false, false, false, false, false]);
});

test('一意性の検証と表示中のメニューの抽出', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t);
  const result = await page.evaluate(() => {
    const { requireSingleElement, getVisibleOverlays } = projectAutoDelete.dom;
    const first = document.createElement('div');
    first.setAttribute('role', 'menu');
    first.textContent = 'visible';
    const second = first.cloneNode(true);
    second.hidden = true;
    document.body.append(first, second);
    const errors = [[], [first, second]].map((items) => {
      try { requireSingleElement(items, '対象'); return null; }
      catch (error) { return error.message; }
    });
    return { same: requireSingleElement([first], '対象') === first, visible: getVisibleOverlays('[role="menu"]').length, errors };
  });
  assert.deepEqual(result, { same: true, visible: 1, errors: ['対象を一意に特定できません。', '対象を一意に特定できません。'] });
});

test('待機は即時成立、DOM変更、入力イベント、例外、確認期限で終了し監視を解除する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t);
  await page.clock.install();
  await page.evaluate(trackDomResources);
  const result = await page.evaluate(async () => {
    const { waitFor } = projectAutoDelete.dom;
    const immediate = await waitFor(() => 'ready', '即時');
    const afterImmediate = domResources();
    let reads = 0;
    const pending = waitFor(() => { reads++; return document.getElementById('later'); }, 'DOM');
    const duringWait = domResources();
    const element = document.createElement('div');
    element.id = 'later';
    document.body.append(element);
    const found = await pending;
    const afterDom = domResources();
    const readsAfterFinish = reads;
    element.textContent = 'changed';
    await Promise.resolve();
    const search = document.querySelector('input');
    const input = waitFor(() => search.value, '入力');
    search.value = 'value';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const inputValue = await input;
    const afterInput = domResources();
    let errorMessage;
    try { await waitFor(() => { throw new Error('reader'); }, '例外'); }
    catch (error) { errorMessage = error.message; }
    const afterError = domResources();
    globalThis.timeoutResult = waitFor(() => null, '期限').then(() => null, (error) => error.message);
    return { immediate, found: found === element, readsAfterFinish, reads, input: inputValue, errorMessage, afterImmediate, duringWait, afterDom, afterInput, afterError, duringTimeout: domResources() };
  });
  assert.equal(result.immediate, 'ready');
  assert.equal(result.found, true);
  assert.equal(result.reads, result.readsAfterFinish);
  assert.equal(result.input, 'value');
  assert.equal(result.errorMessage, 'reader');
  for (const state of [result.afterImmediate, result.afterDom, result.afterInput, result.afterError]) assert.deepEqual(state, NO_DOM_RESOURCES);
  const active = { observers: 1, input: 1, popstate: 0, timers: 1 };
  assert.deepEqual(result.duringWait, active);
  assert.deepEqual(result.duringTimeout, active);
  const timeout = await page.evaluate(() => projectAutoDelete.protocol.UI_TIMEOUT_MS);
  await page.clock.fastForward(timeout);
  assert.equal(await page.evaluate(() => timeoutResult), '期限を確認できませんでした。');
  assert.deepEqual(await page.evaluate(() => domResources()), NO_DOM_RESOURCES);
});
