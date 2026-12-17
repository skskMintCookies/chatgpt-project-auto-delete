const { test } = require('node:test');
const assert = require('node:assert/strict');
const { popupSuite, confirmDeletion, TEST_TIMEOUT_MS, WAIT_MS } = require('../fixtures/browser');
const createPage = popupSuite();
const SIZE_TOLERANCE = 1;
const MANY_PROJECTS = 40;
const LONG_NAME = '非常に長いプロジェクト名'.repeat(12);
const VIEWPORTS = {
  spacious: { width: 720, height: 900 },
  portrait: { width: 360, height: 640 },
  landscape: { width: 640, height: 360 },
  compact: { width: 320, height: 180 },
};

function trackLayoutWork() {
  const pending = new Set();
  let completed = 0;
  const request = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    const id = request((time) => {
      pending.delete(id);
      callback(time);
      completed += 1;
    });
    pending.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    cancel(id);
    pending.delete(id);
  };
  function checkpoint() {
    return new Promise((resolve) => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        request(resolve);
      });
      observer.observe(document.querySelector('main'));
    });
  }
  globalThis.layoutWork = {
    checkpoint,
    state: () => ({ pending: pending.size, completed }),
    async settle(timeout) {
      let timer;
      let expired = false;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => { expired = true; reject(new Error('レイアウト処理が収束しません。')); }, timeout);
      });
      const settled = (async () => {
        do {
          await checkpoint();
          if (expired) return;
        } while (pending.size);
      })();
      try { await Promise.race([settled, deadline]); }
      finally { clearTimeout(timer); }
    },
  };
}

async function pageFor(t, viewport) {
  const page = await createPage(t, trackLayoutWork, viewport);
  await page.waitForFunction(() => mockChrome.calls.ports.length === 1);
  await settleLayout(page);
  return page;
}

function projectNames(count, long = false) {
  return Array.from({ length: count }, (_, i) => long ? `${LONG_NAME}${i}` : `プロジェクト${i}`);
}

async function setProjects(page, count, long = false, notice = '') {
  const names = projectNames(count, long);
  await page.evaluate(({ names, notice }) => {
    const projects = names.map((name, i) => ({ id: `project-${i}`, name }));
    mockChrome.emitState(mockChrome.calls.ports[0], projects, { list: { revision: JSON.stringify(names) } });
    document.querySelector('#notice').textContent = notice;
  }, { names, notice });
  await settleLayout(page);
  await assertContent(page, names, notice);
}

async function settleLayout(page) {
  await page.evaluate((timeout) => layoutWork.settle(timeout), WAIT_MS);
}

async function assertContent(page, names, notice = '') {
  assert.deepEqual(await page.locator('#projects .project span').allTextContents(), names);
  assert.equal(await page.locator('#notice').textContent(), notice);
  assert.equal(await page.locator('#projects .project input').count(), names.length);
  const issues = await page.evaluate(({ tolerance, notice }) => {
    const issues = [];
    const required = ['header h1', '#refresh', '#show-tab', '#status', '#count', '#select-all', '#clear-all', 'footer p', '#delete'];
    if (notice) required.push('#notice');
    const elements = [...required.map((selector) => document.querySelector(selector)), ...document.querySelectorAll('.project span, .project input')];
    const intersects = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > tolerance && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tolerance;
    const contained = (inner, outer) => inner.left >= outer.left - tolerance && inner.right <= outer.right + tolerance && inner.top >= outer.top - tolerance && inner.bottom <= outer.bottom + tolerance;
    const label = (element) => element.id || element.textContent || element.tagName;
    for (const element of elements) {
      if (!element) { issues.push('必須要素がありません'); continue; }
      const rect = element.getBoundingClientRect();
      let visible = rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility === 'visible';
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor);
        if (style.display === 'none' || Number(style.opacity) === 0 || style.contentVisibility === 'hidden' || ancestor.hidden) visible = false;
      }
      if (!visible) issues.push(`非表示: ${label(element)}`);
      if (rect.left < -tolerance || rect.right > document.documentElement.clientWidth + tolerance) issues.push(`横方向の欠落: ${label(element)}`);
      if (element.tagName !== 'INPUT') {
        if (!element.textContent.trim()) issues.push(`文字なし: ${label(element)}`);
        const range = document.createRange();
        range.selectNodeContents(element);
        for (const textRect of range.getClientRects()) {
          if (!contained(textRect, rect)) issues.push(`文字の切断: ${label(element)}`);
          for (let parent = element.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
            const style = getComputedStyle(parent);
            if (style.overflowX === 'hidden' || style.overflowX === 'clip') {
              const parentRect = parent.getBoundingClientRect();
              if (textRect.left < parentRect.left - tolerance || textRect.right > parentRect.right + tolerance) issues.push(`横方向の切断: ${label(element)}`);
            }
            if (style.overflowY === 'hidden' || style.overflowY === 'clip') {
              const parentRect = parent.getBoundingClientRect();
              if (textRect.top < parentRect.top - tolerance || textRect.bottom > parentRect.bottom + tolerance) issues.push(`縦方向の切断: ${label(element)}`);
            }
          }
        }
      }
    }
    for (const group of document.querySelectorAll('header, footer, .status, .selection, .actions, .project, #projects')) {
      const children = [...group.children].filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
      for (let index = 0; index < children.length; index++) {
        for (const other of children.slice(index + 1)) {
          if (intersects(children[index].getBoundingClientRect(), other.getBoundingClientRect())) issues.push(`重なり: ${label(children[index])} / ${label(other)}`);
        }
      }
    }
    return issues;
  }, { tolerance: SIZE_TOLERANCE, notice });
  assert.deepEqual(issues, []);
}

async function measure(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const main = document.querySelector('main');
    const list = document.querySelector('.project-list');
    const items = document.querySelector('#projects');
    const rect = (element) => { const r = element.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; };
    const sections = [...main.children].map(rect);
    const bounds = [...document.querySelectorAll('main, main > *, header button, .selection button, footer button, .project span')].map(rect);
    const rootStyle = getComputedStyle(root);
    const listStyle = getComputedStyle(list);
    return {
      width: root.clientWidth, height: root.clientHeight,
      documentScrollWidth: root.scrollWidth,
      listScroll: root.hasAttribute('data-list-scroll'),
      documentOverflow: root.scrollHeight - root.clientHeight,
      listOverflow: list.scrollHeight - list.clientHeight,
      documentScrollTop: root.scrollTop,
      listScrollTop: list.scrollTop,
      documentOverflowY: rootStyle.overflowY,
      listOverflowY: listStyle.overflowY,
      preferred: parseFloat(root.style.getPropertyValue('--preferred-block-size')),
      controls: main.getBoundingClientRect().height - list.getBoundingClientRect().height,
      listBorder: parseFloat(listStyle.borderBlockStartWidth) + parseFloat(listStyle.borderBlockEndWidth),
      firstRowHeight: items.firstElementChild?.getBoundingClientRect().height ?? 0,
      sections, bounds,
      footer: rect(document.querySelector('footer')),
    };
  });
}

function assertNoHorizontalOverflow(layout) {
  assert.ok(layout.documentScrollWidth <= layout.width + SIZE_TOLERANCE, `scrollWidth=${layout.documentScrollWidth}, width=${layout.width}`);
  assert.ok(layout.bounds.every((rect) => rect.left >= -SIZE_TOLERANCE && rect.right <= layout.width + SIZE_TOLERANCE), JSON.stringify(layout.bounds.filter((rect) => rect.left < -SIZE_TOLERANCE || rect.right > layout.width + SIZE_TOLERANCE)));
}

function assertNoOverlap(layout) {
  for (let i = 1; i < layout.sections.length; i++) {
    assert.ok(layout.sections[i].top >= layout.sections[i - 1].bottom - SIZE_TOLERANCE, JSON.stringify(layout.sections));
  }
}

test('初期表示と全コンテンツ収容時: スクロールや強制操作の前に欠落・重なりを検証する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, VIEWPORTS.spacious);
  await assertContent(page, []);
  const unloaded = await measure(page);
  assert.equal(unloaded.documentScrollTop, 0);
  assert.equal(unloaded.listScrollTop, 0);
  assert.ok(unloaded.documentOverflow <= SIZE_TOLERANCE);
  assertNoHorizontalOverflow(unloaded);
  assertNoOverlap(unloaded);
  assert.equal(await page.locator('#delete').isDisabled(), true);
  await setProjects(page, 3);
  const layout = await measure(page);
  assert.equal(layout.documentScrollTop, 0);
  assert.equal(layout.listScrollTop, 0);
  assert.equal(layout.listScroll, false);
  assert.ok(layout.documentOverflow <= SIZE_TOLERANCE);
  assert.ok(layout.listOverflow <= SIZE_TOLERANCE);
  assert.ok(layout.footer.bottom <= layout.height + SIZE_TOLERANCE);
  assertNoHorizontalOverflow(layout);
  assertNoOverlap(layout);
});

test('一覧だけが収まらない場合は独立スクロールし、操作欄を表示したまま維持する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, VIEWPORTS.portrait);
  await setProjects(page, MANY_PROJECTS);
  const initial = await measure(page);
  assert.equal(initial.documentScrollTop, 0);
  assert.equal(initial.listScrollTop, 0);
  assert.equal(initial.listScroll, true);
  assert.equal(initial.documentOverflowY, 'hidden');
  assert.equal(initial.listOverflowY, 'auto');
  assert.ok(initial.listOverflow > SIZE_TOLERANCE);
  assert.ok(initial.footer.bottom <= initial.height + SIZE_TOLERANCE);
  assertNoHorizontalOverflow(initial);
  assertNoOverlap(initial);
  const last = page.locator('#projects input').last();
  await last.uncheck();
  assert.equal(await last.isChecked(), false);
  assert.equal(await page.locator('#count').textContent(), `${MANY_PROJECTS - 1} / ${MANY_PROJECTS} 件選択`);
  const after = await measure(page);
  assert.ok(after.listScrollTop > 0);
  assert.equal(after.documentScrollTop, 0);
  assert.ok(after.footer.bottom <= after.height + SIZE_TOLERANCE);
  await setProjects(page, 1);
  const reduced = await measure(page);
  assert.equal(reduced.listScroll, false);
  assert.ok(reduced.documentOverflow <= SIZE_TOLERANCE);
  assert.ok(reduced.preferred < initial.preferred);
});

test('操作欄も収まらない場合は文書スクロールで最後の操作欄に到達する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, VIEWPORTS.compact);
  await setProjects(page, 3);
  const initial = await measure(page);
  assert.equal(initial.documentScrollTop, 0);
  assert.equal(initial.listScroll, false);
  assert.ok(initial.documentOverflow > SIZE_TOLERANCE);
  assert.equal(initial.documentOverflowY, 'auto');
  assertNoHorizontalOverflow(initial);
  assertNoOverlap(initial);
  await page.locator('#delete').scrollIntoViewIfNeeded();
  const after = await measure(page);
  assert.ok(after.documentScrollTop > 0);
  assert.ok(after.footer.bottom <= after.height + SIZE_TOLERANCE);
  assert.equal(await page.locator('#delete').isEnabled(), true);
  await confirmDeletion(page, false);
  assert.deepEqual(await page.evaluate(() => mockChrome.calls.ports[0].sent), []);
});

test('縦横比・長い名称・通知・文字拡大で重なりや横方向のはみ出しを発生させない', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, VIEWPORTS.portrait);
  await setProjects(page, 5, true, '通信の通知内容'.repeat(10));
  for (const viewport of [VIEWPORTS.portrait, VIEWPORTS.landscape, VIEWPORTS.compact, VIEWPORTS.spacious]) {
    await page.setViewportSize(viewport);
    await settleLayout(page);
    const layout = await measure(page);
    assertNoHorizontalOverflow(layout);
    assertNoOverlap(layout);
    assert.ok(Number.isFinite(layout.preferred));
    await assertContent(page, projectNames(5, true), '通信の通知内容'.repeat(10));
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = '21px'; });
  await page.setViewportSize(VIEWPORTS.portrait);
  await settleLayout(page);
  const enlarged = await measure(page);
  assertNoHorizontalOverflow(enlarged);
  assertNoOverlap(enlarged);
  await assertContent(page, projectNames(5, true), '通信の通知内容'.repeat(10));
});

test('一覧スクロール開始境界の前後で表示寸法が安定する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, VIEWPORTS.spacious);
  await setProjects(page, 10);
  const full = await measure(page);
  const preferredHeight = Math.ceil(full.preferred);
  const minimumHeight = Math.ceil(full.controls + full.listBorder + full.firstRowHeight);
  assert.ok(preferredHeight > minimumHeight + SIZE_TOLERANCE);
  for (const [height, expected] of [[preferredHeight + SIZE_TOLERANCE, false], [preferredHeight - SIZE_TOLERANCE * 2, true], [minimumHeight + SIZE_TOLERANCE, true], [minimumHeight - SIZE_TOLERANCE * 2, false]]) {
    await page.setViewportSize({ width: VIEWPORTS.spacious.width, height });
    await settleLayout(page);
    const first = await measure(page);
    const activity = await page.evaluate(async () => {
      const before = layoutWork.state();
      const root = document.documentElement;
      const mutations = [];
      const observer = new MutationObserver((records) => mutations.push(...records));
      observer.observe(root, { attributes: true, attributeFilter: ['style', 'data-list-scroll'] });
      try {
        await layoutWork.checkpoint();
        return { before, after: layoutWork.state(), changes: mutations.length + observer.takeRecords().length };
      } finally { observer.disconnect(); }
    });
    const second = await measure(page);
    assert.equal(activity.before.pending, 0);
    assert.deepEqual(activity.after, activity.before);
    assert.equal(activity.changes, 0);
    assert.equal(first.listScroll, expected, `height=${height}`);
    assert.equal(second.listScroll, first.listScroll);
    assert.equal(second.preferred, first.preferred);
    assertNoOverlap(second);
    await assertContent(page, projectNames(10));
  }
});

test('CSSによる表示倍率変更の模擬検証: 表示欠落とスクロール領域の競合を検出する', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const page = await pageFor(t, VIEWPORTS.portrait);
  await setProjects(page, 10, true);
  const initial = await measure(page);
  assertNoHorizontalOverflow(initial);
  for (const zoom of [1.25, 0.8, 1]) {
    await page.evaluate((value) => { document.documentElement.style.zoom = String(value); }, zoom);
    await settleLayout(page);
    const layout = await measure(page);
    assertNoHorizontalOverflow(layout);
    assertNoOverlap(layout);
    assert.ok(Number.isFinite(layout.preferred));
    await assertContent(page, projectNames(10, true));
    if (layout.listScroll) {
      assert.ok(layout.footer.bottom <= layout.height + SIZE_TOLERANCE);
      assert.equal(layout.documentOverflowY, 'hidden');
    } else {
      assert.equal(layout.documentOverflowY, 'auto');
      await page.locator('#delete').scrollIntoViewIfNeeded();
      assert.ok((await measure(page)).footer.bottom <= layout.height + SIZE_TOLERANCE);
    }
  }
});
