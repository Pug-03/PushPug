// Renders the mascot pages with Playwright (the locally installed Chrome).
//   node scripts/mascot-render.mjs sheet            → docs/mascot/sheet.png (+ sheet-dark.png)
//   node scripts/mascot-render.mjs gifs [pose…]     → docs/mascot/<pose>.gif from playground.html
//   node scripts/mascot-render.mjs stills           → docs/mascot/still/<pose>.png (transparent, for the README)
//   node scripts/mascot-render.mjs readme [pose…]   → docs/mascot/readme/<pose>-light.gif, -dark.gif (and hero)
import { chromium } from 'playwright-core';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findChrome } from './chrome.mjs';

const [what = 'sheet', ...rest] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: findChrome() });

async function sheet() {
  for (const dark of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1060, height: 700 }, deviceScaleFactor: 2 });
    await page.emulateMedia({ reducedMotion: 'reduce' }); // held frames, no idle motion
    await page.goto(pathToFileURL(resolve('docs/mascot/sheet.html')).href + (dark ? '#dark' : ''));
    await page.waitForTimeout(900);
    await page.screenshot({ path: `docs/mascot/sheet${dark ? '-dark' : ''}.png`, fullPage: true });
    await page.close();
  }
  console.log('docs/mascot/sheet.png, sheet-dark.png');
}

/** Record each pose as frames (stepping GSAP's clock exactly), then encode a GIF with ffmpeg. */
async function gifs(poses) {
  const page = await browser.newPage({ viewport: { width: 320, height: 320 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(resolve('docs/mascot/playground.html')).href + '#record');
  await page.waitForFunction(() => window.__record);
  const all = poses.length ? poses : await page.evaluate(() => window.__record.poses);
  for (const pose of all) {
    const dir = mkdtempSync(join(tmpdir(), `pug-${pose}-`));
    const { seconds, from } = await page.evaluate((p) => window.__record.start(p), pose);
    const fps = 25;
    const frames = Math.round(seconds * fps);
    for (let i = 0; i < frames; i++) {
      await page.evaluate((t) => window.__record.seek(t), (i + 1) / fps);
      await page.locator('#stage').screenshot({ path: join(dir, `f${String(i).padStart(4, '0')}.png`), omitBackground: true });
    }
    const out = `docs/mascot/${pose}.gif`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, 'f%04d.png'),
      '-vf', 'format=rgba,colorkey=0x000000:0.0001,scale=240:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:reserve_transparent=1[p];[b][p]paletteuse=dither=sierra2_4a:alpha_threshold=128', out]);
    rmSync(dir, { recursive: true, force: true });
    console.log(`${out} (${frames} frames${from ? `, from ${from}` : ''})`);
  }
  await page.close();
}

/** One transparent still per pose (the held face), for the README. */
async function stills() {
  const page = await browser.newPage({ viewport: { width: 320, height: 320 }, deviceScaleFactor: 2 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  mkdirSync('docs/mascot/still', { recursive: true });
  // Normal page (GSAP's clock running), dressed like the recording page.
  await page.goto(pathToFileURL(resolve('docs/mascot/playground.html')).href);
  await page.evaluate(() => document.body.classList.add('record'));
  for (const pose of await page.evaluate(() => window.PushPugMascot.poses)) {
    await page.evaluate((p) => {
      const stage = document.getElementById('stage');
      stage.innerHTML = window.PushPugMascot.svg({ pose: p, size: 290 });
    }, pose);
    await page.waitForTimeout(500);
    await page.locator('#stage').screenshot({ path: `docs/mascot/still/${pose}.png`, omitBackground: true });
  }
  console.log('docs/mascot/still/*.png');
}

/**
 * Looping GIFs for the README: Pug at the top, and one per face. A GIF only has on/off transparency, which leaves
 * jagged edges, so each is drawn on GitHub's own page colour instead, once for light and once for dark.
 */
const README_THEMES = { light: '#ffffff', dark: '#0d1117' };
// Seconds per loop: a whole number of each pose's repeating moves where they allow it.
const README_LOOPS = { sit: 7.6, sleep: 4.8, check: 6, alert: 5.4, merge: 3.6, success: 4.7, conflict: 4.4, fail: 6.2, pass: 3.6, welcome: 7.6, love: 3 };
async function readme(poses) {
  mkdirSync('docs/mascot/readme', { recursive: true });
  const all = poses.length ? poses : ['hero', ...Object.keys(README_LOOPS)];
  for (const [theme, bg] of Object.entries(README_THEMES)) {
    const page = await browser.newPage({ viewport: { width: 320, height: 320 }, deviceScaleFactor: 1 });
    // The same blinks and glances every run, so a re-render doesn't change files for nothing.
    await page.addInitScript(() => {
      let s = 20261221;
      Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    });
    await page.goto(pathToFileURL(resolve('docs/mascot/playground.html')).href + '#record');
    await page.waitForFunction(() => window.__record);
    await page.addStyleTag({ content: `body.record, body.record #stage { background: ${bg}; }` });
    for (const name of all) {
      const pose = name === 'hero' ? 'sit' : name;
      const px = name === 'hero' ? 300 : 180;
      const fps = name === 'hero' ? 25 : 16;
      const dir = mkdtempSync(join(tmpdir(), `pug-readme-${name}-`));
      await page.evaluate((p) => window.__record.settled(p), pose);
      const frames = Math.round(README_LOOPS[pose] * fps);
      for (let i = 0; i < frames; i++) {
        await page.evaluate((t) => window.__record.seek(t), i / fps);
        await page.locator('#stage').screenshot({ path: join(dir, `f${String(i).padStart(4, '0')}.png`) });
      }
      const out = `docs/mascot/readme/${name}-${theme}.gif`;
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, 'f%04d.png'),
        '-vf', `scale=${px}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        '-loop', '0', out]);
      rmSync(dir, { recursive: true, force: true });
      console.log(`${out} (${frames} frames)`);
    }
    await page.close();
  }
}

if (what === 'sheet') await sheet();
else if (what === 'readme') await readme(rest);
else if (what === 'stills') await stills();
else if (what === 'gifs') await gifs(rest);
await browser.close();
