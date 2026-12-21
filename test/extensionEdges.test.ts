// The extension's classes when things overlap, fail or wait for an answer.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { makeTeam, write, read, commitAll, commitAndPush, type Team } from './helpers';
import { git } from '../src/git/exec';
import { findRepoRoot } from '../src/git/repo';
import { SharedStore } from '../src/core/storage';
import { RepoManager } from '../src/ext/repoManager';
import { Actions } from '../src/ext/actions';
import { Alerts } from '../src/ext/alerts';
import { ChecksWatcher } from '../src/ext/checks';
import { ModeController } from '../src/ext/modes';
import { SettingsPage } from '../src/ext/settingsPage';
import { SetupWizard } from '../src/ext/wizard';
import { PullRequests } from '../src/ext/pullRequests';
import { StatusBar } from '../src/ext/statusBar';
import { TeamViewProvider } from '../src/ext/teamView';
import { Updates } from '../src/ext/updates';
import { readSettings, resetAllSettings } from '../src/ext/settings';

const stub = vscode as any;
const logged: string[] = [];
const log = { appendLine: (l: string) => void logged.push(l) } as any;
const texts = (): string[] => stub.shown.map((s: any) => s.text);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => unknown, ms = 8000) {
  for (const end = Date.now() + ms; !ok(); await sleep(10)) if (Date.now() > end) assert.fail(`never happened: ${what}; shown: ${texts().join(' | ')}`);
}
const memory = () => {
  const data = new Map<string, unknown>();
  return { get: (k: string, d?: unknown) => data.get(k) ?? d, update: async (k: string, v: unknown) => void data.set(k, v) };
};
const context = () =>
  ({
    workspaceState: memory(), globalState: memory(), subscriptions: [], extensionUri: stub.Uri.file('/ext'), globalStorageUri: stub.Uri.file('/gs'),
    extension: { id: 'a.b', extensionPath: '/ext/x', packageJSON: { version: '1.0.0', repository: { url: 'https://github.com/o/r' } } },
  }) as any;
const folder = (fsPath: string) => ({ uri: { scheme: 'file', fsPath } });
const unanswered = () => new Promise<undefined>(() => undefined);

const cleanups: Array<() => unknown> = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  stub.shown.length = stub.commandsRun.length = stub.panels.length = logged.length = 0;
  Object.assign(stub.hooks, { answer: () => undefined, openText: async () => undefined, command: async () => undefined, pick: async () => undefined });
  Object.assign(stub.config, { store: { 'pushpug.language': 'en' }, delay: 0, fail: null });
  stub.extensions.getExtension = () => undefined;
  stub.authentication.getSession = async () => undefined;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function team(): Promise<Team & { root: string }> {
  const t = await makeTeam();
  cleanups.push(t.cleanup);
  return { ...t, root: (await findRepoRoot(t.bob))! };
}
function manager(...roots: string[]): RepoManager {
  stub.workspace.workspaceFolders = roots.map(folder);
  const repos = new RepoManager(context(), log);
  repos.canAutoFetch = () => false;
  cleanups.push(async () => {
    await settled(repos);
    repos.dispose();
  });
  return repos;
}
const settled = async (repos: RepoManager) => {
  for (const e of repos.list()) await repos.withLock(e.root, async () => undefined);
};
/** Bob committed the same line as alice: a pull stops with a conflict. */
async function conflicting(t: Team & { root: string }) {
  write(t.alice, 'app.txt', 'A\n');
  await commitAndPush(t.alice, 'a');
  write(t.bob, 'app.txt', 'B\n');
  await commitAll(t.bob, 'b');
  await git(t.bob, ['fetch', '-q']);
}

describe('pulling', () => {
  test('Esc in the repo picker pulls nothing', async () => {
    const teams = [await team(), await team()];
    for (const t of teams) {
      write(t.alice, 'n.txt', 'x\n');
      await commitAndPush(t.alice, 'new');
      await git(t.bob, ['fetch', '-q']);
    }
    const repos = manager(...teams.map((t) => t.root));
    await repos.discover();
    await settled(repos);
    let offered = 0;
    stub.hooks.pick = async (items: unknown[]) => void (offered = items.length);
    assert.equal(await new Actions(repos, { clear() {} } as any, log).pull(), undefined);
    assert.equal(offered, 2);
    assert.deepEqual(repos.list().map((e) => e.snapshot?.state), ['behind', 'behind']);
  });

  test('a pull that ends in a conflict never shows "new commits" in between', async () => {
    const t = await team();
    await conflicting(t);
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const seen: string[] = [];
    repos.onDidChange(() => seen.push(`${repos.get(t.root)!.phase} ${repos.get(t.root)!.snapshot!.state}`));
    await new Actions(repos, { clear() {} } as any, log).pull(t.root);
    assert.ok(!seen.includes('idle behind'), seen.join(', '));
    assert.equal(seen.at(-1), 'idle conflict');
  });

  test('"Finish merge" and Push pressed twice act and speak once', async () => {
    const t = await team();
    await conflicting(t);
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    await actions.pull(t.root);
    await actions.conflicts.chooseSide(t.root, 'app.txt', 'mine');
    stub.shown.length = 0;
    await Promise.all([actions.finishMerge(t.root), actions.finishMerge(t.root)]);
    await actions.finishMerge(t.root); // an old pop-up's button
    assert.equal(stub.shown.length, 1, texts().join(' | '));
    assert.equal(repos.get(t.root)!.lastResult!.result.kind, 'ok');
    stub.shown.length = 0;
    await Promise.all([actions.push(t.root), actions.push(t.root)]);
    assert.equal(stub.shown.length, 1, texts().join(' | '));
  });

  test('Push on a task branch connected to main asks where the commits should go', async () => {
    const t = await team();
    await git(t.bob, ['checkout', '-q', '-b', 'feature', 'origin/main']);
    write(t.bob, 'f.txt', 'f\n');
    await commitAll(t.bob, 'wip');
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    let sent = 0;
    actions.onSendForReview = async () => void sent++;
    const onMain = () => git(t.remote, ['log', '--format=%s', 'main']);
    await actions.push(t.root);
    assert.match(texts()[0], /feature.*main/);
    assert.doesNotMatch(await onMain(), /wip/);
    stub.hooks.answer = (_t: string, b: string[]) => b.find((x) => x === 'Send for review instead');
    await actions.push(t.root);
    assert.equal(sent, 1);
    stub.hooks.answer = (_t: string, b: string[]) => b.find((x) => x === 'Push to main');
    await actions.push(t.root);
    assert.match(await onMain(), /wip/);
    // A teammate pushed first: one more question for that, but not the same one twice.
    write(t.bob, 'f2.txt', 'f\n');
    await commitAll(t.bob, 'wip 2');
    await git(t.alice, ['pull', '-q']);
    write(t.alice, 'a.txt', 'a\n');
    await commitAndPush(t.alice, 'alice');
    stub.shown.length = 0;
    stub.hooks.answer = (_t: string, b: string[]) => b.find((x) => x === 'Push to main' || x === 'Merge, then push for me');
    await actions.push(t.root);
    assert.match(await onMain(), /wip 2/);
    assert.equal(texts().filter((x) => /is connected to/.test(x)).length, 1, texts().join(' | '));
  });

  test('an answer about one branch never pushes another', async () => {
    const t = await team();
    for (const f of ['f1', 'f2']) {
      await git(t.bob, ['checkout', '-q', '-b', f, 'origin/main']);
      write(t.bob, `${f}.txt`, f);
      await commitAll(t.bob, `${f} work`);
    }
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    const onMain = () => git(t.remote, ['log', '--format=%s', 'main']);
    const switchAt = (button: string) => async (_t: string, b: string[]) => {
      const choice = b.find((x) => x === button) ?? b.find((x) => x === 'Push to main');
      if (choice === button) await git(t.bob, ['checkout', '-q', 'f2']);
      return choice;
    };
    await git(t.bob, ['checkout', '-q', 'f1']);
    let asked = 0;
    stub.hooks.answer = async (_t: string, b: string[]) => {
      if (asked++) return undefined;
      await git(t.bob, ['checkout', '-q', 'f2']);
      return b.find((x) => x === 'Push to main');
    };
    await actions.push(t.root);
    assert.doesNotMatch(await onMain(), /work/);
    assert.match(texts().at(-1)!, /f2.*is connected to/, 'asks about f2');
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'alice');
    await git(t.bob, ['checkout', '-q', 'f1']);
    stub.hooks.answer = switchAt('Merge, then push for me');
    const f2 = await git(t.bob, ['rev-parse', 'f2']);
    await actions.push(t.root);
    assert.doesNotMatch(await onMain(), /work/);
    assert.equal(await git(t.bob, ['rev-parse', 'f2']), f2, 'nothing merged into f2');
    assert.match(texts().at(-1)!, /another branch/);
  });

  test('work left in the stash is mentioned for every kind of merge, without an old Undo', { skip: process.platform === 'win32' }, async () => {
    const t = await team();
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    write(t.alice, 'one.txt', '1\n');
    await commitAndPush(t.alice, 'one');
    await actions.pull(t.root);
    assert.ok(repos.get(t.root)!.undo);
    write(t.alice, 'two.txt', '2\n');
    await commitAndPush(t.alice, 'two');
    await git(t.bob, ['fetch', '-q']);
    write(t.bob, '.git/hooks/post-merge', '#!/bin/sh\necho hook > app.txt\n');
    chmodSync(join(t.bob, '.git/hooks/post-merge'), 0o755);
    write(t.bob, 'app.txt', 'mine\n');
    stub.shown.length = 0;
    const r = await actions.mergeFrom(t.root, 'origin/main');
    assert.equal(r?.kind === 'ok' && r.stashKept, true);
    assert.match(texts().join(), /Pop Latest Stash/);
    assert.equal(repos.get(t.root)!.undo, undefined, 'the undo of the earlier pull is gone');
  });

  test('"Undo Last Merge" takes the newest of two repos', async () => {
    const [a, b] = [await team(), await team()];
    for (const t of [a, b]) {
      write(t.alice, 'n.txt', 'n\n');
      await commitAndPush(t.alice, 'n');
    }
    const repos = manager(a.root, b.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    const [first, last] = repos.list();
    await actions.pull(first.root);
    await sleep(5);
    await actions.pull(last.root);
    await actions.undo();
    assert.ok(first.undo);
    assert.equal(last.undo, undefined);
  });

  test('no "new commits" alert next to the answer to my own pull or push', async () => {
    const t = await team();
    const repos = manager(t.root);
    const alerts = new Alerts(new SharedStore(join(t.dir, 'store')), log);
    repos.onDidCheck((...args) => alerts.onCheck(...args));
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, alerts, log);
    write(t.bob, 'b.txt', 'b\n');
    await commitAll(t.bob, 'b');
    write(t.alice, 'config.json', 'team\n');
    await commitAndPush(t.alice, 'one');
    await actions.push(t.root);
    await sleep(100);
    assert.equal(texts().length, 1, texts().join(' | '));
    write(t.bob, 'config.json', 'mine\n');
    write(t.alice, 'two.txt', '2\n');
    await commitAndPush(t.alice, 'two');
    stub.shown.length = 0;
    await actions.pull(t.root);
    await sleep(100);
    assert.equal(texts().length, 1, texts().join(' | '));
    write(t.alice, 'three.txt', '3\n');
    await commitAndPush(t.alice, 'three');
    stub.shown.length = 0;
    await repos.refresh(t.root, { fetch: true });
    await until('the next push is announced', () => texts().length);
  });

  async function withAlerts() {
    const t = await team();
    const repos = manager(t.root);
    const alerts = new Alerts(new SharedStore(join(t.dir, 'store')), log);
    repos.onDidCheck((...args) => alerts.onCheck(...args));
    await repos.discover();
    await settled(repos);
    return { t, repos, alerts, actions: new Actions(repos, alerts, log) };
  }
  const announced = () => texts().filter((x) => /pushed new code/.test(x));

  test('a push that came in while I settled a conflict is still announced', async () => {
    const { t, repos, actions } = await withAlerts();
    await conflicting(t);
    await actions.pull(t.root);
    write(t.alice, 'later.txt', 'l\n');
    await commitAndPush(t.alice, 'later');
    await repos.refresh(t.root, { fetch: true });
    write(t.bob, 'app.txt', 'both\n');
    await git(t.bob, ['add', 'app.txt']);
    stub.shown.length = 0;
    await actions.finishMerge(t.root);
    await until('the alert', () => announced().length);
    assert.equal(texts().some((x) => /up to date/i.test(x)), false, texts().join(' | '));
  });

  test('a pull that could not reach the remote does not use up the alert; undo does not repeat it', async () => {
    const { t, actions } = await withAlerts();
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    await git(t.bob, ['fetch', '-q']);
    await git(t.bob, ['remote', 'set-url', 'origin', join(t.dir, 'nowhere')]);
    await actions.pull(t.root);
    await until('the alert', () => announced().length);
    await git(t.bob, ['remote', 'set-url', 'origin', t.remote]);
    write(t.alice, 'm.txt', 'm\n');
    await commitAndPush(t.alice, 'm');
    await actions.pull(t.root);
    stub.shown.length = 0;
    await actions.undo(t.root);
    await sleep(100);
    assert.deepEqual(announced(), []);
  });

  test('an undo while snoozed keeps the alert about a newer push for later', async () => {
    const { t, repos, alerts, actions } = await withAlerts();
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    await actions.pull(t.root);
    let quiet = true;
    alerts.isQuiet = () => quiet;
    write(t.alice, 'm.txt', 'm\n');
    await commitAndPush(t.alice, 'm');
    await repos.refresh(t.root, { fetch: true });
    await actions.undo(t.root);
    await sleep(50);
    assert.deepEqual(announced(), []);
    quiet = false;
    await repos.refresh(t.root, { fetch: false });
    await until('the alert', () => announced().length);
  });

  test('"Send for review" that was turned away asks one thing at a time', async () => {
    const { t, repos, alerts, actions } = await withAlerts();
    await git(t.alice, ['checkout', '-q', '-b', 'task/x']);
    write(t.alice, 'a.txt', 'a\n');
    await commitAll(t.alice, 'a');
    await git(t.alice, ['push', '-q', 'origin', 'task/x']);
    await git(t.bob, ['checkout', '-q', '-b', 'task/x']);
    write(t.bob, 'b.txt', 'b\n');
    await commitAll(t.bob, 'b');
    await repos.refresh(t.root, { fetch: false });
    const prs = new PullRequests(context(), repos, actions, alerts, { githubToken: async () => null, signIn: async () => false } as any, log);
    stub.hooks.answer = async () => {
      await repos.refresh(t.root, { fetch: false });
      await sleep(50);
      return undefined;
    };
    await prs.sendForReview(t.root);
    assert.deepEqual(announced(), []);
    await prs.idle();
    prs.dispose();
  });

  test('pull request checks after a repo check can be waited for, and stop after dispose', async () => {
    const t = await team();
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const prs = new PullRequests(context(), repos, new Actions(repos, { clear() {} } as any, log), { isQuiet: () => true } as any, { githubToken: async () => null } as any, log);
    let looked = 0;
    let done = 0;
    (prs as any).remoteOf = async () => {
      looked++;
      await sleep(150);
      done++;
      return null;
    };
    await repos.refresh(t.root, { fetch: false });
    await prs.idle();
    assert.equal(done, looked, 'idle() waits for the work a check started');
    assert.ok(looked > 0);
    prs.dispose();
    await repos.refresh(t.root, { fetch: false });
    await prs.idle();
    assert.equal(looked, done);
    assert.equal(looked, 1, 'nothing more after dispose');
  });

  test('"Send for review" goes on to the pull request after merging what was on the branch', async () => {
    const t = await team();
    await git(t.alice, ['checkout', '-q', '-b', 'task/x']);
    write(t.alice, 'a.txt', 'a\n');
    await commitAll(t.alice, 'a');
    await git(t.alice, ['push', '-q', 'origin', 'task/x']);
    await git(t.bob, ['checkout', '-q', '-b', 'task/x']);
    write(t.bob, 'b.txt', 'b\n');
    await commitAll(t.bob, 'b');
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    const prs = new PullRequests(context(), repos, actions, { isQuiet: () => true, announce: async () => undefined } as any, { githubToken: async () => 'x', signIn: async () => true } as any, log);
    (prs as any).remoteOf = async () => ({ forge: 'github', slug: 'o/r' });
    const created: string[] = [];
    globalThis.fetch = (async (_url: string, o: any) => {
      const json = o?.method === 'POST' ? { number: 7, title: 'x', html_url: 'https://github.com/o/r/pull/7', state: 'open', user: { login: 'bob' }, head: { ref: 'task/x', sha: 'a' }, base: { ref: 'main' } } : [];
      if (o?.method === 'POST') created.push(JSON.parse(o.body).head);
      return { ok: true, status: o?.method === 'POST' ? 201 : 200, headers: { get: () => null }, json: async () => json };
    }) as any;
    stub.hooks.answer = (_t: string, b: string[]) => b.find((x) => x === 'Merge, then push for me');
    await prs.sendForReview(t.root);
    assert.deepEqual(created, ['task/x'], texts().join(' | '));
    assert.match(texts().at(-1)!, /#7/);
    await prs.idle();
    prs.dispose();
  });

  test('"Send for review" opens a GitLab merge request with the GitLab sign-in', async () => {
    const t = await team();
    await git(t.bob, ['checkout', '-q', '-b', 'task/y']);
    write(t.bob, 'y.txt', 'y\n');
    await commitAll(t.bob, 'y');
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    const sent: unknown[] = [];
    const gitlab: any = async (path: string, o?: { method?: string; body?: unknown }) => {
      if (o?.method === 'POST') {
        sent.push([path, o.body]);
        return { status: 201, json: { iid: 5, title: 'y', web_url: 'https://gitlab.com/g/p/-/merge_requests/5', state: 'opened', source_branch: 'task/y', target_branch: 'main' } };
      }
      return { status: 200, json: [] };
    };
    const ci = { githubToken: async () => undefined, signIn: async () => false, gitlab: { requester: async (host: string) => (host === 'gitlab.com' ? gitlab : null) } };
    const prs = new PullRequests(context(), repos, actions, { isQuiet: () => true, announce: async () => undefined } as any, ci as any, log);
    (prs as any).remoteOf = async () => ({ forge: 'gitlab', host: 'gitlab.com', slug: 'g/p' });
    stub.shown.length = 0;
    await prs.sendForReview(t.root);
    assert.deepEqual(sent.map((x: any) => x[0]), ['/projects/g%2Fp/merge_requests'], texts().join(' | '));
    assert.equal((sent[0] as any)[1].source_branch, 'task/y');
    assert.match(texts().at(-1)!, /^Merge request !5 is open/);
    await prs.idle();
    prs.dispose();
  });

  test('"Save & send" commits everything with Pug\'s message, leaves a key file out, and pushes', async () => {
    const t = await team();
    write(t.bob, 'app.txt', 'mine\n');
    write(t.bob, 'id_rsa', 'secret\n');
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    assert.equal(repos.get(t.root)!.snapshot?.changed, 2);
    const actions = new Actions(repos, { clear() {} } as any, log);
    let suggested = '';
    stub.hooks.input = async (o: any) => ((suggested = o.value), `${o.value}!`);
    stub.hooks.answer = (_t: string, b: string[]) => b.find((x) => x === 'Leave them out' || x === 'Push now');
    await actions.saveAndSend(t.root);
    assert.equal(suggested, 'Update app.txt');
    assert.equal((await git(t.bob, ['log', '-1', '--format=%s', 'origin/main'])).trim(), 'Update app.txt!', 'pushed');
    assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), '?? id_rsa');
    stub.hooks.input = async () => undefined;
  });

  test('"Cancel the pull" on a conflict puts everything back, and "Undo Last Merge" does the same', async () => {
    const t = await team();
    write(t.alice, 'app.txt', 'A\n');
    await commitAndPush(t.alice, 'a');
    write(t.bob, 'app.txt', 'B\n');
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    stub.shown.length = 0;
    let offered: string[] = [];
    stub.hooks.answer = (_text: string, buttons: string[]) => ((offered = buttons), undefined);
    assert.equal((await actions.pull(t.root))?.kind, 'autostashConflict');
    await sleep(5);
    assert.ok(offered.includes('Cancel the pull'), 'the conflict pop-up offers it');
    assert.equal(actions.canCancel(t.root), true);
    await actions.undo(t.root);
    assert.equal(read(t.bob, 'app.txt'), 'B\n');
    assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), 'M app.txt');
    assert.equal(actions.canCancel(t.root), false);
    assert.match(texts().at(-1)!, /back to how it was before the pull/);
  });

  test('an old "Finish merge" button says nothing while uncommitted work conflicts', async () => {
    const t = await team();
    write(t.alice, 'app.txt', 'A\n');
    await commitAndPush(t.alice, 'a');
    write(t.bob, 'app.txt', 'B\n');
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    const actions = new Actions(repos, { clear() {} } as any, log);
    repos.get(t.root)!.undo = {} as any;
    assert.equal((await actions.pull(t.root))?.kind, 'autostashConflict');
    assert.equal(repos.get(t.root)!.undo, undefined, 'the undo of an earlier pull is gone');
    stub.shown.length = 0;
    await actions.finishMerge(t.root);
    assert.deepEqual(texts(), []);
  });

  test('"Finish merge" shows at once while a check is running, and goes back when there is none', async () => {
    const t = await team();
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    let release = () => {};
    const checking = new Promise<void>((r) => (release = r));
    void repos.withLock(t.root, () => checking);
    const done = new Actions(repos, { clear() {} } as any, log).finishMerge(t.root);
    assert.equal(repos.get(t.root)!.phase, 'pulling');
    release();
    await done;
    assert.equal(repos.get(t.root)!.phase, 'idle');
    assert.deepEqual(texts(), []);
  });

  test('work git could not put back, and files no longer tracked, are explained', async () => {
    const t = await team();
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    await git(t.bob, ['rm', '-q', '--cached', 'app.txt']);
    const repos = manager(t.root);
    await repos.discover();
    await settled(repos);
    await new Actions(repos, { clear() {} } as any, log).pull(t.root);
    assert.match(texts().join(), /app\.txt/);
  });
});

describe('finding repositories', () => {
  test('a project opened through a link is one repo', { skip: process.platform === 'win32' }, async () => {
    const t = await team();
    const link = join(t.dir, 'link');
    symlinkSync(t.root, link);
    const opened = { rootUri: { fsPath: link }, state: { onDidChange: new stub.EventEmitter().event } };
    const api = { repositories: [opened], onDidOpenRepository: new stub.EventEmitter().event, onDidCloseRepository: new stub.EventEmitter().event, git: { path: 'git' } };
    stub.extensions.getExtension = () => ({ isActive: true, exports: { getAPI: () => api } });
    const repos = manager(link);
    await repos.init();
    assert.equal(repos.list().length, 1);
  });

  test('a folder added while a scan is running is kept', async () => {
    const t = await team();
    const repos = manager();
    for (let i = 0; i < 12; i++) {
      stub.workspace.workspaceFolders = [folder(t.alice)];
      const first = repos.discover();
      stub.workspace.workspaceFolders = [t.alice, t.bob].map(folder);
      await Promise.all([first, repos.discover()]);
      assert.equal(repos.list().length, 2, `round ${i}`);
    }
  });

  test('status bar: a detached HEAD is not "not linked to a remote"', () => {
    assert.equal(StatusBar.aggregate([{ snapshot: { state: 'detached' } } as any]), 'detached');
  });
});

const frequency = (modes: ModeController) => {
  const quiet = () => ({ dispose() {} });
  return { modes, repos: { list: () => [], onDidChange: quiet }, scheduler: { effective: undefined, onDidChange: quiet }, ci: { signedIn: false, onDidChange: quiet, signIn: async () => false } } as any;
};
function settingsPage() {
  SettingsPage.show(context(), frequency(new ModeController(log)), {} as any, 'look');
  const p = stub.panels.at(-1);
  cleanups.push(() => p.dispose());
  return p;
}
function wizard(backend = 'alerter') {
  const desktop = { backend: async () => backend, notifier: { reset() {}, show: async () => 'none' } };
  SetupWizard.show(context(), desktop as any, async () => 'disabled', () => undefined, frequency(new ModeController(log)));
  const p = stub.panels.at(-1);
  cleanups.push(() => p.dispose());
  return p;
}

describe('settings', () => {
  test('a change that cannot be saved is explained, and the page shows the real value again', async () => {
    const page = settingsPage();
    page.receive({ type: 'ready' });
    stub.config.fail = 'Unable to write into user settings.';
    for (const m of [{ type: 'setSetting', key: 'notifyDesktop', value: false }, { type: 'setMode', mode: 'fast' }]) {
      stub.shown.length = page.posted.length = 0;
      page.receive(m);
      await until('state posted again', () => page.posted.some((x: any) => x.type === 'state' && x.settings.notifyDesktop));
      assert.match(texts().join(), /Unable to write/);
    }
    const setup = wizard();
    await until('wizard drawn', () => setup.webview.html);
    setup.webview.html = '';
    stub.shown.length = 0;
    setup.receive({ type: 'setNotify', key: 'notifyDesktop', value: false });
    await until('wizard redrawn', () => setup.webview.html);
    assert.match(texts().join(), /Unable to write/);
  });

  test('start-up survives settings that cannot be repaired', async () => {
    stub.config.store['pushpug.checkIntervalSeconds'] = 1;
    stub.config.fail = 'Unable to write into user settings.';
    await new ModeController(log).init();
    assert.match(logged.join('\n'), /Unable to write/);
  });

  test('modes clicked quickly one after the other: the last one wins completely', async () => {
    stub.config.delay = 4;
    const modes = new ModeController(log);
    await modes.setMode('batterySaver');
    const want = JSON.stringify(modes.config);
    for (const gap of [1, 12]) {
      const first = modes.setMode('fast');
      await sleep(gap);
      await Promise.all([first, modes.setMode('batterySaver')]);
      assert.equal(modes.mode, 'batterySaver');
      assert.equal(JSON.stringify(modes.config), want);
    }
  });

  test('"Reset all" covers every setting, and says so after a language change too', async () => {
    stub.config.store = Object.fromEntries(Object.keys(stub.defaults).map((k) => [k, 'x']));
    await resetAllSettings();
    assert.deepEqual(stub.config.store, {});
    stub.config.store = { 'pushpug.language': 'th' };
    const page = settingsPage();
    page.receive({ type: 'ready' });
    page.receive({ type: 'reset' });
    await until('reset', () => !stub.config.store['pushpug.language']);
    await sleep(50);
    page.posted.length = 0;
    page.receive({ type: 'ready' }); // the page was loaded again in the new language
    await until('notice', () => page.posted.some((m: any) => m.notice));
  });

  test('"Send test" answers the wizard while its pop-ups are still open', async () => {
    const setup = wizard('osascript');
    await until('wizard drawn', () => setup.webview.html);
    stub.hooks.answer = (_t: string, b: string[]) => (b.length ? unanswered() : undefined);
    setup.receive({ type: 'test' });
    await until('result', () => setup.posted.some((m: any) => m.type === 'testResult'), 1000);
  });
});

test('"Check for updates" works while an earlier update pop-up is unanswered', async () => {
  globalThis.fetch = (async () => ({ ok: true, json: async () => ({ tag_name: 'v9.0.0', html_url: 'https://x', assets: [] }) })) as any;
  stub.hooks.answer = unanswered;
  const updates = new Updates(context(), log);
  cleanups.push(() => updates.dispose());
  void updates.check(false);
  await until('first pop-up', () => stub.shown.length === 1);
  void updates.check(true);
  await until('second pop-up', () => stub.shown.length === 2, 1000);
});

test('"Check for updates" pressed while the automatic look is running still answers', async () => {
  globalThis.fetch = (async () => (await sleep(50), { ok: true, json: async () => ({ tag_name: 'v1.0.0', html_url: 'https://x', assets: [] }) })) as any;
  const updates = new Updates(context(), log);
  cleanups.push(() => updates.dispose());
  void updates.check(false);
  await updates.check(true);
  await until('answer', () => /newest PushPug/.test(texts().join()), 1000);
});

describe('GitHub checks', () => {
  async function watching(opts: { mine: boolean; delay: number; alerts?: boolean }) {
    const t = await team();
    write(opts.mine ? t.bob : t.alice, 'm', 'm');
    await commitAndPush(opts.mine ? t.bob : t.alice, 'work');
    await git(t.bob, ['fetch', '-q']);
    await git(t.bob, ['remote', 'set-url', 'origin', 'https://github.com/o/r.git']);
    stub.authentication.getSession = async () => ({ accessToken: 'x' });
    globalThis.fetch = (async (url: string) => {
      await sleep(opts.delay);
      const json = url.includes('check-runs') ? { check_runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'failure' }] } : { statuses: [] };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => json };
    }) as any;
    const repos = manager(t.root);
    const alerts = new Alerts(new SharedStore(join(t.dir, 'store')), log);
    const ci = new ChecksWatcher(context(), repos, { actionsSeconds: () => 20 } as any, alerts, log);
    cleanups.push(() => ci.dispose());
    if (opts.alerts) {
      alerts.checksLine = (e) => ci.quickLine(e);
      repos.onDidCheck((e, p) => alerts.onCheck(e, p));
    }
    await sleep(0); // signed in
    return { t, repos, ci };
  }

  test('a failure is shown in the views while its pop-up is still open', async () => {
    const { t, repos, ci } = await watching({ mine: true, delay: 0 });
    let told = 0;
    ci.onDidChange(() => told++);
    stub.hooks.answer = unanswered;
    await repos.discover();
    await until('pop-up', () => stub.shown.length);
    await until('views told', () => told > 0, 1000);
    assert.equal(ci.stateFor(t.root)?.state, 'failure');
    assert.equal((ci as any).item.visible, true);
  });

  test('a failure is announced even when GitHub answers slowly', async () => {
    const { repos } = await watching({ mine: false, delay: 3300, alerts: true });
    await repos.discover();
    await until('warning', () => texts().some((x) => /failing its checks/.test(x)), 12_000);
  });
});

test('a commit\'s checks open once the page is ready, however long it takes', async () => {
  const repos = manager();
  const view = new TeamViewProvider(context(), repos, {} as any);
  const receive = new stub.EventEmitter();
  const posted: any[] = [];
  view.resolveWebviewView({
    visible: true, onDidChangeVisibility: () => ({ dispose() {} }), onDidDispose: () => ({ dispose() {} }),
    webview: { html: '', cspSource: 'x', asWebviewUri: (u: unknown) => u, postMessage: async (m: unknown) => posted.push(m), onDidReceiveMessage: receive.event },
  } as any);
  const opened = () => posted.filter((m) => m.type === 'expandChecks').map((m) => m.sha);
  view.reveal('/r', 'abc');
  await sleep(350);
  assert.deepEqual(opened(), []);
  receive.fire({ type: 'ready' });
  await until('opened', () => opened().length === 1);
  view.reveal('/r', 'def');
  assert.deepEqual(opened(), ['abc', 'def']);
});

test('a hidden view is sent nothing until it shows again', async () => {
  const t = await team();
  const repos = manager(t.root);
  const view = new TeamViewProvider(context(), repos, {} as any);
  const visibility = new stub.EventEmitter();
  const posted: any[] = [];
  const panel = {
    visible: false, onDidChangeVisibility: visibility.event, onDidDispose: () => ({ dispose() {} }),
    webview: { html: '', cspSource: 'x', asWebviewUri: (u: unknown) => u, postMessage: async (m: unknown) => posted.push(m), onDidReceiveMessage: () => ({ dispose() {} }) },
  };
  view.resolveWebviewView(panel as any);
  await repos.discover();
  await settled(repos);
  await sleep(100);
  assert.equal(posted.length, 0);
  panel.visible = true;
  visibility.fire(undefined);
  assert.equal(posted[0].view.repos[0].branch, 'main');
});

test('the history is only read again when the branch has new commits', async () => {
  const t = await team();
  const repos = manager(t.root);
  await repos.discover();
  await settled(repos);
  const entry = repos.get(t.root)!;
  const before = entry.recent;
  assert.equal(before.length, 1);
  await repos.refresh(t.root, { fetch: true });
  assert.equal(entry.recent, before);
  write(t.alice, 'new.txt', 'x\n');
  await commitAndPush(t.alice, 'new work');
  await repos.refresh(t.root, { fetch: true });
  assert.deepEqual(entry.recent.map((c) => c.subject), ['new work', 'Initial commit']);
});

test('settings are read from the defaults in package.json', () => assert.equal(readSettings().notifyDesktop, true));
