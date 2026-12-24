// The My Team page (media/team.js) in headless Chrome. Skipped where Chrome isn't installed.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { webviewStrings } from '../src/i18n';
// @ts-expect-error plain JS helper shared with the screenshot script
import { findChrome } from '../scripts/chrome.mjs';

let chrome: string | undefined;
try {
  chrome = findChrome();
} catch {
  /* not installed */
}

const repo = (over: object) => ({
  root: '/r', name: 'shop', branch: 'main', upstream: 'origin/main', state: 'upToDate', phase: 'idle', behind: 0, ahead: 0,
  incoming: [], recent: [], overlap: [], conflict: null, error: null, checkedAt: Date.now(), lastResult: null, ...over,
});
const commit = (over: object) => ({ sha: 'a'.repeat(40), author: 'Alice', email: 'a@x', time: 1, subject: 'Work', isNew: false, ...over });
const failed = { state: 'failure', passed: 0, total: 1, items: [{ id: 'run-1', name: 'unit tests', state: 'failure', duration: 75, canExplain: true }] };
const both = (a: string, b: string, deletes = '') => [a, b].map((side) => ({ side, deletes: side === deletes }));

describe('My Team page', { skip: chrome ? false : 'Chrome not found' }, () => {
  let browser: Browser;
  let page: Page;
  before(async () => {
    browser = await chromium.launch({ executablePath: chrome, headless: true });
  });
  after(() => browser?.close());

  async function open(...repos: object[]) {
    page = await browser.newPage();
    await page.clock.install();
    const init = JSON.stringify({ lang: 'en', theme: 'light', strings: webviewStrings('en'), view: { repos, selected: 0 } }).replace(/</g, '\\u003c');
    await page.setContent(`<html><body><div id="app"></div><script type="application/json" id="pp-init">${init}</script></body></html>`);
    await page.evaluate('window.posted = []; window.acquireVsCodeApi = () => ({ postMessage: (m) => posted.push(m), getState() {}, setState() {} })');
    for (const f of ['vendor/gsap.min.js', 'vendor/MorphSVGPlugin.min.js', 'mascot.js', 'icons.js', 'team.js']) await page.addScriptTag({ path: resolve('media', f) });
  }
  const send = (view: object) => page.evaluate((v) => (globalThis as any).dispatchEvent(new (globalThis as any).MessageEvent('message', { data: { type: 'view', view: v } })), view);
  const mode = () => page.locator('#hero').getAttribute('data-mode');
  const posted = () => page.evaluate('posted.filter((m) => m.type !== "ready")');

  test('"merged" celebrates a few seconds, then shows the real state by itself', async () => {
    await open(repo({}));
    const at = await page.evaluate('Date.now()');
    await send({ repos: [repo({ lastResult: { kind: 'ok', pulled: 3, at } })], selected: 0 });
    assert.equal(await mode(), 'success');
    await page.clock.runFor(3000);
    assert.equal(await mode(), 'success');
    await page.clock.runFor(1000);
    assert.equal(await mode(), 'upToDate');
  });

  test('the pug stops moving while it is scrolled out of sight', async () => {
    await open(repo({}));
    const paused = async (want: boolean) => {
      for (const end = Date.now() + 5000; (await page.evaluate('gsap.globalTimeline.paused()')) !== want; ) assert.ok(Date.now() < end, `paused: ${want}`);
    };
    await page.evaluate('document.body.style.height = "5000px"; scrollTo(0, 4000)');
    await paused(true);
    await page.evaluate('scrollTo(0, 0)');
    await paused(false);
  });

  test('the pug moves at full speed while it reacts, and rests at 30 frames a second', async () => {
    await open(repo({}));
    await page.evaluate('window.frames = 0; gsap.ticker.add(() => frames++)');
    const framesIn = async (ms: number) => {
      await page.evaluate('frames = 0');
      await page.clock.runFor(ms);
      return (await page.evaluate('frames')) as number;
    };
    await page.clock.runFor(5000);
    const idle = await framesIn(1000);
    assert.ok(idle <= 32, `${idle} frames a second at rest`);
    await page.evaluate(`(() => { const s = document.querySelector('svg.pug'); s.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })); document.dispatchEvent(new PointerEvent('pointerup')); })()`);
    const busy = await framesIn(500);
    assert.ok(busy >= 28, `${busy} frames in half a second after a click`);
    await page.clock.runFor(5000);
    assert.ok((await framesIn(1000)) <= 32, 'back to rest');
  });

  test('finished blinks are not kept', async () => {
    await open(repo({ state: 'behind', behind: 1 }));
    await page.clock.runFor(30_000);
    const kept = (await page.evaluate('(({ timers, loops }) => timers.length + loops.length)(document.querySelector("svg.pug").__pug)')) as number;
    assert.ok(kept <= 8, `${kept} kept`);
  });

  test('the celebration makes way for an undo and for a new conflict', async () => {
    await open(repo({}));
    const ok = { kind: 'ok', pulled: 3, at: (await page.evaluate('Date.now()')) as number };
    await send({ repos: [repo({ lastResult: ok })], selected: 0 });
    assert.equal(await mode(), 'success');
    await send({ repos: [repo({ lastResult: ok, state: 'behind', behind: 1, incoming: [commit({})] })], selected: 0 });
    assert.equal(await mode(), 'behind');
    await send({ repos: [repo({ lastResult: { kind: 'mergeConflict', at: ok.at + 1 }, state: 'conflict', conflict: { kind: 'merge', files: ['a.txt'], pick: [] } })], selected: 0 });
    assert.equal(await mode(), 'conflict');
  });

  test('the celebration belongs to one repo', async () => {
    await open(repo({}), repo({ root: '/other', name: 'api' }));
    const at = await page.evaluate('Date.now()');
    await send({ repos: [repo({ lastResult: { kind: 'ok', pulled: 3, at } }), repo({ root: '/other', name: 'api' })], selected: 0 });
    await page.getByRole('button', { name: 'api' }).click();
    assert.equal(await mode(), 'upToDate');
  });

  test('binary and text conflicts: pick a side or fix, Merge Editor on the text file', async () => {
    await open(repo({ state: 'conflict', conflict: { kind: 'autostash', files: ['img/a.png', 'z.txt'], pick: [{ file: 'img/a.png', reason: 'binary', choices: both('mine', 'team') }] } }));
    await page.getByRole('button', { name: 'Use mine: img/a.png' }).click();
    await page.getByRole('button', { name: "Use teammate's: img/a.png" }).click();
    await page.getByRole('button', { name: 'Fix: z.txt' }).click();
    await page.getByRole('button', { name: 'Open Merge Editor' }).click();
    assert.deepEqual(await posted(), [
      { type: 'chooseSide', root: '/r', file: 'img/a.png', side: 'mine' },
      { type: 'chooseSide', root: '/r', file: 'img/a.png', side: 'team' },
      { type: 'openFile', root: '/r', file: 'z.txt' },
      { type: 'mergeEditor', root: '/r', file: 'z.txt' },
    ]);
    assert.equal(await page.locator('.help').count(), 1);
  });

  test('a pull that stopped at a conflict can be cancelled, only when PushPug made it', async () => {
    const conflict = { kind: 'merge', files: ['a.txt'], pick: [] };
    await open(repo({ state: 'conflict', conflict }));
    assert.equal(await page.getByRole('button', { name: 'Cancel the pull' }).count(), 0);
    await send({ repos: [repo({ state: 'conflict', conflict, canCancel: true })], selected: 0 });
    await page.getByRole('button', { name: 'Cancel the pull' }).click();
    assert.deepEqual(await posted(), [{ type: 'cancelPull', root: '/r' }]);
  });

  test('"Save & send" shows with files not sent yet, and not during a conflict', async () => {
    await open(repo({ changed: 3 }));
    await page.getByRole('button', { name: 'Save & send' }).click();
    assert.deepEqual(await posted(), [{ type: 'saveAndSend', root: '/r' }]);
    assert.match(await page.locator('.save-card').innerText(), /3 file\(s\) not sent yet/);
    await send({ repos: [repo({ changed: 3, state: 'conflict', conflict: { kind: 'merge', files: ['a.txt'], pick: [] } })], selected: 0 });
    assert.equal(await page.getByRole('button', { name: 'Save & send' }).count(), 0);
  });

  test('only files to pick: no Merge Editor button and no help card', async () => {
    await open(repo({ state: 'conflict', conflict: { kind: 'merge', files: ['.DS_Store'], pick: [{ file: '.DS_Store', reason: 'binary', choices: both('mine', 'team') }] } }));
    assert.equal(await page.getByRole('button', { name: 'Open Merge Editor' }).count(), 0);
    assert.equal(await page.locator('.help').count(), 0);
    await page.getByRole('button', { name: 'Stop tracking .DS_Store' }).click();
    assert.deepEqual(await posted(), [{ type: 'untrackDsStore', root: '/r' }]);
  });

  test('a choice that deletes the file says so', async () => {
    await open(repo({ state: 'conflict', conflict: { kind: 'merge', files: ['n.txt'], pick: [{ file: 'n.txt', reason: 'deleted', choices: both('mine', 'team', 'team') }] } }));
    assert.equal(await page.getByRole('button', { name: "Use teammate's (delete): n.txt" }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Use mine: n.txt' }).count(), 1);
  });

  test('a conflicting pull request can be sent again once main is merged in', async () => {
    const card = (ahead: number) => repo({ branch: 'task/x', ahead, pr: { base: 'main', branch: 'task/x', onBase: false, unpushed: 2, github: true, workflow: 'ask', pr: { number: 7, title: 'x', url: 'https://github.com/a/b/pull/7', status: 'conflict' } } });
    await open(card(0));
    const send = page.getByRole('button', { name: 'Send new commits' });
    assert.equal(await send.count(), 0);
    await page.evaluate((v) => (globalThis as any).postMessage({ type: 'view', view: v }, '*'), { repos: [card(1)], selected: 0 });
    await send.click();
    assert.deepEqual(await posted(), [{ type: 'pr', root: '/r', act: 'send' }]);
  });

  test('on GitLab the card says "merge request !7", on GitHub "pull request #7"', async () => {
    const card = (forge: string) => repo({ branch: 'task/x', pr: { base: 'main', branch: 'task/x', onBase: false, unpushed: 2, github: true, forge, workflow: 'ask', pr: { number: 7, title: 'x', url: 'https://x/7', status: 'open' } } });
    await open(card('gitlab'));
    assert.match(await page.locator('.pr-card').innerText(), /Merge request !7 is waiting for review/);
    await send({ repos: [card('github')], selected: 0 });
    assert.match(await page.locator('.pr-card').innerText(), /Pull request #7 is waiting for review/);
  });

  test('the headline follows the branch, the error and the authors', async () => {
    const headline = () => page.locator('#hero .hero-text').innerText();
    await open(repo({ state: 'noUpstream', upstream: null, branch: 'feature/cart' }));
    await send({ repos: [repo({ state: 'noUpstream', upstream: null, branch: 'bugfix/pay' })], selected: 0 });
    assert.match(await headline(), /bugfix\/pay/);
    await send({ repos: [repo({ state: 'error', error: { code: 'other', text: 'first' } })], selected: 0 });
    await send({ repos: [repo({ state: 'error', error: { code: 'other', text: 'second' } })], selected: 0 });
    assert.match(await headline(), /second/);
    const by = (author: string) => repo({ state: 'behind', behind: 1, incoming: [commit({ author, email: author })] });
    await send({ repos: [by('Alice')], selected: 0 });
    await send({ repos: [by('Carol')], selected: 0 });
    assert.match(await headline(), /Carol/);
  });

  test('a rebase waiting to be continued is not "switch branch"', async () => {
    await open(repo({ state: 'detached', branch: null, upstream: null, rebasing: true }));
    assert.equal(await page.getByRole('button', { name: 'Switch branch' }).count(), 0);
    await page.getByRole('button', { name: 'Open Source Control' }).click();
    assert.deepEqual(await posted(), [{ type: 'command', id: 'scm' }]);
  });

  test('redrawing keeps the keyboard focus, and unchanged history is left alone', async () => {
    const view = (over: object = {}) => ({ repos: [repo({ state: 'behind', behind: 1, recent: [commit({ checks: failed })], ...over }), repo({ root: '/other', name: 'api' })], selected: 0 });
    await open(...view().repos);
    const focused = () => page.evaluate('document.activeElement.getAttribute("data-act")');
    await page.locator('[data-act=toggleChecks]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await focused(), 'toggleChecks');
    await page.evaluate('document.querySelector(".tl-item").kept = true');
    await send(view({ checkedAt: Date.now() + 1 }));
    assert.equal(await page.evaluate('document.querySelector(".tl-item").kept'), true);
    await page.getByRole('button', { name: 'api' }).focus();
    await page.keyboard.press('Enter');
    assert.equal(await focused(), 'select');
    await page.locator('[data-act=push]').focus();
    await send(view());
    assert.equal(await focused(), 'push');
  });

  test('when the pressed button is gone, the focus goes to the next one or the headline', async () => {
    const conflict = (...files: string[]) => repo({ state: 'conflict', conflict: { kind: 'merge', files: [...files, 'z.txt'], pick: files.map((file) => ({ file, reason: 'binary', choices: both('mine', 'team') })) } });
    await open(conflict('a.png', 'b.png'));
    await page.locator('summary').click(); // closed by the user
    await page.getByRole('button', { name: 'Use mine: a.png' }).focus();
    await send({ repos: [conflict('b.png')], selected: 0 });
    assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Use mine: b.png');
    assert.equal(await page.evaluate('document.querySelector("details.help").open'), false, 'the help card stays closed');
    await send({ repos: [repo({ state: 'behind', behind: 1, incoming: [commit({})] })], selected: 0 });
    await page.locator('[data-act=pull]').focus();
    await send({ repos: [repo({ phase: 'pulling' })], selected: 0 });
    assert.equal(await page.evaluate('document.activeElement.className'), 'hero-title');
  });

  test('pressing Pull while Pug barks leaves no bark lines on the cheeks', async () => {
    await open(repo({}));
    const lines = () => page.evaluate('Number(getComputedStyle(document.querySelector(".p-barkLines")).opacity)');
    await page.clock.runFor(1000);
    await send({ repos: [repo({ state: 'behind', behind: 1, incoming: [commit({})] })], selected: 0 });
    await page.clock.runFor(500);
    assert.equal(await lines(), 0, 'not before the first bark');
    for (let i = 0; i < 40 && !((await lines()) as number); i++) await page.clock.runFor(50);
    assert.ok(((await lines()) as number) > 0, 'barking');
    await send({ repos: [repo({ phase: 'pulling' })], selected: 0 });
    await page.clock.runFor(1500);
    assert.equal(await lines(), 0);
  });

  test('stars, hearts and a poke cut short by the next state leave nothing behind', async () => {
    await open(repo({}));
    const opacity = (part: string) => page.evaluate(`Math.max(...[...document.querySelectorAll('.p-${part}')].map((e) => Number(getComputedStyle(e).opacity)))`) as Promise<number>;
    const until = async (part: string) => {
      for (let i = 0; i < 80 && (await opacity(part)) < 0.5; i++) await page.clock.runFor(50);
      assert.ok((await opacity(part)) >= 0.5, `${part} shown`);
    };
    const poke = () => page.evaluate(`document.querySelector('.mascot').dispatchEvent(new PointerEvent('pointerdown', { button: 0 })); document.dispatchEvent(new PointerEvent('pointerup'))`);
    const behind = () => send({ repos: [repo({ state: 'behind', behind: 1, incoming: [commit({})] })], selected: 0 });
    const pulling = () => send({ repos: [repo({ phase: 'pulling' })], selected: 0 });
    await page.clock.runFor(1000);
    await send({ repos: [repo({ lastResult: { kind: 'ok', pulled: 1, at: await page.evaluate('Date.now()') } })], selected: 0 });
    await until('star');
    await pulling();
    await page.clock.runFor(1000);
    assert.equal(await opacity('star'), 0);
    for (let i = 0; i < 5; i++) await poke();
    await until('heartUp');
    await behind();
    await page.clock.runFor(1000);
    assert.equal(await opacity('heartUp'), 0);
    await poke();
    await page.clock.runFor(200);
    await pulling();
    await page.clock.runFor(2000);
    assert.equal(await opacity('knot'), 1, 'the poke does not bring the old face back');
  });

  test('while pulling, the ropes run into the braid; with reduced motion they are drawn but still', async () => {
    await open(repo({}));
    for (const f of ['base.css', 'team.css']) await page.addStyleTag({ path: resolve('media', f) });
    const running = () => page.evaluate(`document.querySelector('.merge-art').getAnimations({ subtree: true }).map((a) => a.animationName).sort().join()`);
    await send({ repos: [repo({ phase: 'pulling' })], selected: 0 });
    assert.equal(await running(), 'tm-rope,tm-rope,tm-rope,tm-tassel');
    await page.evaluate('document.querySelector(".merge-art").kept = true');
    await send({ repos: [repo({ phase: 'pulling', checkedAt: Date.now() + 1 })], selected: 0 });
    assert.equal(await page.evaluate('document.querySelector(".merge-art").kept'), true, 'an update during the pull does not restart the picture');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await running(), '');
    assert.equal(await page.locator('.merge-art').isVisible(), true);
  });

  test('a failure log keeps its place when another commit arrives', async () => {
    const mine = commit({ checks: failed });
    await open(repo({ recent: [mine] }));
    await page.addStyleTag({ path: resolve('media', 'team.css') });
    await page.locator('[data-act=toggleChecks]').click();
    await page.locator('[data-act=why]').click();
    await page.evaluate((d) => (globalThis as any).dispatchEvent(new (globalThis as any).MessageEvent('message', { data: d })), {
      type: 'checkDetail', sha: 'a'.repeat(40), id: 'run-1', detail: { kind: 'tests', log: Array.from({ length: 200 }, (_, i) => `line ${i}`) },
    });
    await page.locator('.ck-log').focus();
    await page.evaluate('document.querySelector(".ck-log").scrollTop = 120');
    await send({ repos: [repo({ recent: [commit({ sha: 'b'.repeat(40) }), mine] })], selected: 0 });
    assert.deepEqual(await page.evaluate('[document.activeElement.className, document.querySelector(".ck-log").scrollTop]'), ['ck-log', 120]);
  });

  test('cards fit a narrow side bar', async () => {
    const long = 'a-very-long-file-name-that-goes-on.png';
    await open(repo({ state: 'conflict', recent: [commit({ checks: failed })], conflict: { kind: 'other', files: [long, '.DS_Store'], pick: [long, '.DS_Store'].map((file) => ({ file, reason: 'deleted', choices: both('current', 'incoming', 'incoming') })) } }));
    await page.locator('[data-act=toggleChecks]').click();
    for (const f of ['base.css', 'team.css']) await page.addStyleTag({ path: resolve('media', f) });
    await page.locator('[data-act=why]').click();
    await page.evaluate((d) => (globalThis as any).dispatchEvent(new (globalThis as any).MessageEvent('message', { data: d })), {
      type: 'checkDetail', sha: 'a'.repeat(40), id: 'run-1', detail: { step: 'Run npm test', kind: 'tests', log: ['x'], url: 'https://github.com/a' },
    });
    // Linux draws with DejaVu Sans, much wider than the Mac font: Verdana is as wide, and on every OS.
    await page.addStyleTag({ content: 'body { font-family: Verdana, "DejaVu Sans", sans-serif; }' });
    await page.setViewportSize({ width: 170, height: 800 });
    const wide = await page.evaluate(`[...document.querySelectorAll('.alert-card button, .alert-card p, .ck-why, .ck-name')].filter((e) => e.getBoundingClientRect().right > innerWidth || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)`);
    assert.deepEqual(wide, []);
    const why = await page.evaluate(`(() => { const p = document.querySelector('.ck-panel').getBoundingClientRect(), b = document.querySelector('.ck-why').getBoundingClientRect(); return b.right <= p.right && document.querySelector('.ck-name').clientWidth > 40; })()`);
    assert.equal(why, true, '"Why did it fail?" and the check name are visible');
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    assert.equal(await page.evaluate(`(() => { const p = document.querySelector('.ck-panel').getBoundingClientRect().right; return [...document.querySelectorAll('.ck-detail *, .ck-state')].every((e) => e.getBoundingClientRect().right <= p); })()`), true, 'the answer fits');
    const same = 'src/components/a-long-name-of-file.tsx';
    await send({ repos: [repo({ state: 'behind', behind: 1, incoming: [commit({})], overlap: [same] })], selected: 0 });
    assert.equal(await page.locator('.files').count(), 1);
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the same-file card fits');
    await send({ repos: [repo({ phase: 'pulling' })], selected: 0 });
    for (const width of [170, 261, 275, 300, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const fits = `(() => { const h = document.querySelector('.hero').getBoundingClientRect(); return [...document.querySelectorAll('.hero-mascot, .hero-extra, .merge-art')].every((e) => e.getBoundingClientRect().left >= h.left && e.getBoundingClientRect().right <= h.right); })()`;
      assert.equal(await page.evaluate(fits), true, `the pulling picture fits at ${width}`);
      const ratio = await page.evaluate(`document.querySelector('.mascot').getBoundingClientRect().width / document.querySelector('.merge-art').getBoundingClientRect().width`);
      assert.ok(Math.abs((ratio as number) - 200 / 240) < 0.01, `the ropes stay behind the cheeks at ${width}`);
    }
  });
});
