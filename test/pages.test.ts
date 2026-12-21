// The settings page and the setup wizard in headless Chrome. Skipped where Chrome isn't installed.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { webviewStrings } from '../src/i18n';
import { DEFAULT_CONFIG, LIMITS, PRESETS, estimate, estimateActions, presetConfig } from '../src/core/frequency';
// @ts-expect-error plain JS helper shared with the screenshot script
import { findChrome } from '../scripts/chrome.mjs';

let chrome: string | undefined;
try {
  chrome = findChrome();
} catch {
  /* not installed */
}

const per = estimate(60, [1]);
const freq = {
  mode: 'custom', config: DEFAULT_CONFIG, limits: LIMITS, repoCount: 1, effective: null, nowText: '', signedIn: false, ghFound: false, snoozeUntil: 0,
  presets: Object.fromEntries(Object.keys(PRESETS).map((m) => [m, { ...presetConfig(m as 'fast'), estimate: per }])),
  estimates: { check: per, background: per, actions: estimateActions(120) },
};
const settings = { language: 'en', theme: 'light', notifyInVSCode: true, notifyDesktop: true, notifyBackground: false, quietEnabled: true, quietStart: '22:00', quietEnd: '08:00', checksFor: 'all', prWorkflow: 'ask' };

describe('settings and setup pages', { skip: chrome ? false : 'Chrome not found' }, () => {
  let browser: Browser;
  let page: Page;
  before(async () => {
    browser = await chromium.launch({ executablePath: chrome, headless: true });
  });
  after(() => browser?.close());

  async function open(init: object, script: string, saved: object = {}) {
    page = await browser.newPage();
    await page.setContent(`<html class="theme-light"><body><div id="app"></div><script type="application/json" id="pp-init">${JSON.stringify(init).replace(/</g, '\\u003c')}</script></body></html>`);
    await page.evaluate((s) => {
      const g = globalThis as any;
      g.posted = [];
      g.saved = s;
      g.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => g.posted.push(m), getState: () => g.saved, setState: (v: unknown) => (g.saved = v) });
    }, saved);
    for (const f of ['base.css', 'controls.css', script + '.css']) await page.addStyleTag({ path: resolve('media', f) });
    for (const f of ['vendor/gsap.min.js', 'vendor/MorphSVGPlugin.min.js', 'mascot.js', 'icons.js', 'modes.js', script + '.js']) await page.addScriptTag({ path: resolve('media', f) });
  }
  const posted = (type: string) => page.evaluate((t) => (globalThis as any).posted.filter((m: any) => m.type === t), type);
  const unnamed = () =>
    page.evaluate(`[...document.querySelectorAll('input, [role=switch]')].map((e) => (e.getAttribute('aria-label') ?? e.labels?.[0]?.textContent ?? e.textContent).trim()).filter((n) => !n || /[{}]|^(start|end)$/.test(n))`);

  async function openSettings(lang: 'en' | 'th', saved?: object) {
    await open({ lang, strings: webviewStrings(lang), platform: 'darwin', bgSupported: true, section: 'frequency' }, 'settings', saved);
    await page.evaluate((m) => (globalThis as any).dispatchEvent(new (globalThis as any).MessageEvent('message', { data: m })), { type: 'state', settings, freq });
  }
  async function openWizard() {
    const strings = { en: webviewStrings('en'), th: webviewStrings('th') };
    const init = { lang: 'en', theme: 'light', strings, platform: 'darwin', backend: 'alerter', bgSupported: true, notify: settings, freq, quiet: { enabled: true, start: '22:00', end: '08:00' }, github: { signedIn: false, gh: false, onPass: true, for: 'all' } };
    await open(init, 'wizard');
  }

  test('every switch and box has a name of its own, without placeholders', async () => {
    for (const lang of ['en', 'th'] as const) {
      await openSettings(lang);
      assert.deepEqual(await unnamed(), [], lang);
    }
    await openWizard();
    assert.deepEqual(await unnamed(), [], 'wizard');
  });

  test('the names of the check modes stay whole', async () => {
    await openSettings('en');
    for (const width of [780, 860, 940]) {
      await page.setViewportSize({ width, height: 900 });
      assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.mode-name')].flatMap((n) => [...n.childNodes]).filter((n) => {
        if (!n.textContent.trim()) return false;
        const r = document.createRange();
        r.selectNodeContents(n);
        return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size > 1 && !/\\s/.test(n.textContent.trim());
      }).map((n) => n.textContent)`), [], `at ${width}`);
    }
  });

  test('an emptied number box goes back to its value instead of resetting the setting', async () => {
    await openSettings('en');
    const box = page.locator('input[type=number][data-field=checkSeconds]');
    await box.fill('');
    await box.blur();
    assert.deepEqual(await posted('setValues'), []);
    assert.equal(await box.inputValue(), String(DEFAULT_CONFIG.checkSeconds));
  });

  test('changing the language keeps the place on the page', async () => {
    await openSettings('en');
    const language = page.locator('[data-group=language][data-value=th]');
    await language.click();
    const before = await page.evaluate('scrollY');
    assert.ok(Number(before) > 0);
    await openSettings('th', await page.evaluate('saved'));
    assert.equal(await page.evaluate('Math.abs(scrollY - ' + before + ') < 60'), true);
    assert.equal(await page.evaluate('document.activeElement.getAttribute("data-group")'), 'language');
  });

  test('the GitLab account card signs in, shows the server, and signs out', async () => {
    await openSettings('en');
    const signIn = page.locator('[data-act=gitlabSignIn]');
    const signOut = page.locator('[data-act=gitlabSignOut]');
    assert.equal(await signIn.isVisible(), true);
    assert.equal(await signOut.isVisible(), false);
    await signIn.click();
    assert.equal((await posted('gitlabSignIn')).length, 1);
    await page.evaluate((m) => (globalThis as any).dispatchEvent(new (globalThis as any).MessageEvent('message', { data: m })), { type: 'state', settings, freq: { ...freq, gitlab: ['gitlab.com'] } });
    assert.equal(await signIn.isVisible(), false);
    assert.match(await page.locator('[data-text=glAccount]').textContent() ?? '', /Signed in to gitlab\.com/);
    await signOut.click();
    assert.equal((await posted('gitlabSignOut')).length, 1);
  });

  test('wizard: a double click on Next moves one step, and language keeps the focus', async () => {
    await openWizard();
    await page.evaluate('document.getElementById("next").click(), document.getElementById("next").click()');
    assert.equal(await page.evaluate('document.querySelector(".wz-step.is-active").dataset.step'), '1');
    await page.evaluate(`document.querySelector('.opt[data-group=lang][data-value=th]').focus()`);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate('document.activeElement.getAttribute("data-value")'), 'th');
  });
});
