const { before, after } = require('node:test');
const { tmpdir } = require('node:os');
const { readFileSync, mkdirSync, mkdtempSync, rmSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { SOURCE, PROJECT_LIST_FILES } = require('./source');

const PROJECTS_URL = 'https://chatgpt.com/projects';
const CHROMIUM_ERROR_URL = 'chrome-error://chromewebdata/';
const BROWSER_TMPDIR = tmpdir();
const RUNTIME = resolve(__dirname, '../.runtime');
mkdirSync(RUNTIME, { recursive: true });
for (const name of ['TMPDIR', 'TMP', 'TEMP']) process.env[name] = RUNTIME;
process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium } = require('playwright-core');
const WAIT_MS = 10000;
const TEST_TIMEOUT_MS = 40000;
const launchOptions = {
  headless: true,
  env: { ...process.env, TMPDIR: BROWSER_TMPDIR, TMP: BROWSER_TMPDIR, TEMP: BROWSER_TMPDIR },
  ...(process.env.TEST_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TEST_CHROMIUM_EXECUTABLE } : { channel: 'chromium' }),
};

async function routeProjects(context) {
  await context.setOffline(true);
  const html = readFileSync(join(__dirname, 'projects.html'), 'utf8');
  const script = readFileSync(join(__dirname, 'projects.js'), 'utf8');
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (url === PROJECTS_URL) await route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    else if (url === 'https://chatgpt.com/fixture-projects.js') await route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: script });
    else if (url.startsWith('chrome-extension://')) await route.continue();
    else await route.abort();
  });
  context.on('page', (page) => {
    let fixtureNavigationStarted = false;
    function handleNavigation(frame) {
      if (fixtureNavigationStarted || frame !== page.mainFrame()) return;
      const url = frame.url();
      if (url !== CHROMIUM_ERROR_URL && !url.startsWith(PROJECTS_URL)) return;
      fixtureNavigationStarted = true;
      void page.goto(PROJECTS_URL).catch((error) => {
        console.error(`模擬プロジェクト画面の読み込みに失敗しました: ${error.message}`);
      });
    }
    page.on('framenavigated', handleNavigation);
    handleNavigation(page.mainFrame());
  });
}

function browserPages() {
  let browser;
  before(async () => { browser = await chromium.launch(launchOptions); });
  after(async () => { await browser?.close(); });
  return async (t, viewport = { width: 720, height: 720 }) => {
    const context = await browser.newContext({ viewport });
    t.after(() => context.close());
    await context.route('**/*', (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    return page;
  };
}

function browserSuite() {
  const newPage = browserPages();
  return async (t, files = PROJECT_LIST_FILES, viewport) => {
    const page = await newPage(t, viewport);
    await page.setContent(readFileSync(join(__dirname, 'projects.html'), 'utf8').replace('<script src="/fixture-projects.js"></script>', ''));
    await page.addScriptTag({ path: join(__dirname, 'projects.js') });
    for (const file of files) await page.addScriptTag({ path: join(SOURCE, file) });
    return page;
  };
}

function popupSuite() {
  const newPage = browserPages();
  return async (t, configure = null, viewport, useClock = false) => {
    const page = await newPage(t, viewport);
    const html = readFileSync(join(SOURCE, 'popup/popup.html'), 'utf8')
      .replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
    await page.setContent(html);
    await page.addStyleTag({ path: join(SOURCE, 'popup/popup.css') });
    await page.addScriptTag({ path: join(__dirname, 'chrome.js') });
    if (configure) await page.evaluate(configure);
    if (useClock) await page.clock.install();
    await page.addScriptTag({ path: join(SOURCE, 'shared/protocol.js') });
    await page.addScriptTag({ path: join(SOURCE, 'popup/layout.js') });
    await page.addScriptTag({ path: join(SOURCE, 'popup/popup.js') });
    return page;
  };
}

async function extensionFixture(t) {
  mkdirSync(RUNTIME, { recursive: true });
  const profile = mkdtempSync(join(RUNTIME, 'profile-'));
  let context;
  t.after(async () => {
    try { await context?.close(); }
    finally { rmSync(profile, { recursive: true, force: true }); }
  });
  context = await chromium.launchPersistentContext(profile, {
    ...launchOptions,
    viewport: { width: 720, height: 720 },
    args: [`--disable-extensions-except=${SOURCE}`, `--load-extension=${SOURCE}`],
  });
  context.setDefaultTimeout(WAIT_MS);
  await routeProjects(context);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: WAIT_MS });
  const popupUrl = `chrome-extension://${new URL(worker.url()).host}/popup/popup.html`;
  async function openPopup({ waitReady = true } = {}) {
    const page = await context.newPage();
    await page.goto(popupUrl);
    if (waitReady) {
      await page.waitForFunction(() => !document.querySelector('#refresh').disabled, undefined, { timeout: WAIT_MS * 2 });
    }
    return page;
  }
  const popup = await openPopup();
  if (await popup.locator('#count').textContent() !== '3 / 3 件選択') {
    throw new Error(`模擬一覧への接続に失敗しました: ${await popup.locator('#status').textContent()}`);
  }
  const projects = context.pages().find((page) => page.url() === PROJECTS_URL);
  if (!projects || !await projects.evaluate(() => Array.isArray(globalThis.fixture?.confirmed))) {
    throw new Error('テスト専用の模擬プロジェクト画面を確認できません。');
  }
  return { context, worker, popup, projects, openPopup, popupUrl };
}

async function waitCount(page, text) {
  await page.waitForFunction((expected) => document.querySelector('#count').textContent === expected, text);
}

async function waitOperation(page, text) {
  await page.waitForFunction((expected) => document.querySelector('#operation').textContent.includes(expected), text);
}

async function confirmDeletion(popup, accept = true) {
  popup.once('dialog', (dialog) => accept ? dialog.accept() : dialog.dismiss());
  await popup.locator('#delete').click();
}

module.exports = { PROJECTS_URL, WAIT_MS, TEST_TIMEOUT_MS, browserSuite, popupSuite, extensionFixture, waitCount, waitOperation, confirmDeletion };
