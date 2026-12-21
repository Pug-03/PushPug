// The extension's own classes with a stand-in `vscode` module (test/vscodeStub.cjs).
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { makeTeam, write, commitAll, commitAndPush, type Team } from './helpers';
import { git } from '../src/git/exec';
import { findRepoRoot } from '../src/git/repo';
import { RepoManager } from '../src/ext/repoManager';
import { Actions } from '../src/ext/actions';

const stub = vscode as any;
const logged: string[] = [];
const log = { appendLine: (l: string) => void logged.push(l) } as any;
const context = () => {
  const data = new Map<string, unknown>();
  return { workspaceState: { get: (k: string, d: unknown) => data.get(k) ?? d, update: async (k: string, v: unknown) => void data.set(k, v) } } as any;
};

let t: Team;
let root: string;
let repos: RepoManager;
beforeEach(async () => {
  t = await makeTeam();
  root = (await findRepoRoot(t.bob))!;
  stub.shown.length = 0;
  stub.commandsRun.length = 0;
  logged.length = 0;
  Object.assign(stub.hooks, { answer: () => undefined, openText: async () => undefined, command: async () => undefined, pick: async () => undefined });
  stub.workspace.workspaceFolders = [{ uri: { scheme: 'file', fsPath: root } }];
  stub.extensions.getExtension = () => undefined;
  repos = new RepoManager(context(), log);
  repos.canAutoFetch = () => false;
});
afterEach(async () => {
  for (const e of repos.list()) await repos.withLock(e.root, async () => undefined);
  repos.dispose();
  t.cleanup();
});

describe('watching repositories', () => {
  const gitApi = () => {
    const open = new stub.EventEmitter();
    const close = new stub.EventEmitter();
    const api = { repositories: [] as any[], onDidOpenRepository: open.event, onDidCloseRepository: close.event, git: { path: 'git' } };
    stub.extensions.getExtension = () => ({ isActive: true, exports: { getAPI: () => api } });
    const repo = (p: string) => ({ rootUri: { fsPath: p }, state: { onDidChange: undefined as any, emitter: new stub.EventEmitter() } });
    const make = (p: string) => {
      const r = repo(p);
      r.state.onDidChange = r.state.emitter.event;
      return r;
    };
    return { api, make };
  };

  test('a repo VS Code opens after the folder scan is watched too, once', async () => {
    const { api, make } = gitApi();
    await repos.init();
    assert.equal(repos.list().length, 1);
    const late = make(root);
    api.repositories.push(late);
    await repos.discover();
    await repos.discover();
    assert.equal(late.state.emitter.listeners.size, 1);
  });

  test('closed and reopened: the new repository object is watched, the old one released', async () => {
    const { api, make } = gitApi();
    const first = make(root);
    api.repositories.push(first);
    await repos.init();
    api.repositories.length = 0;
    await repos.discover();
    const second = make(root);
    api.repositories.push(second);
    await repos.discover();
    assert.equal(first.state.emitter.listeners.size, 0);
    assert.equal(second.state.emitter.listeners.size, 1);
  });

  test('a repo opened while a scan is running is not forgotten', async () => {
    const { api, make } = gitApi();
    await repos.init();
    const other = make((await findRepoRoot(t.alice))!);
    const scan = repos.discover(); // waits for git on the workspace folder
    api.repositories.push(other);
    await scan;
    assert.equal(repos.list().length, 2);
  });
});

describe('opening files with conflicts', () => {
  let actions: Actions;
  const BIN = (n: number) => Buffer.from([0, n, n]);

  async function conflict(files: Record<string, [string | Buffer, string | Buffer]>) {
    for (const [f, [mine, team]] of Object.entries(files)) {
      write(t.alice, f, team);
      write(root, f, mine);
    }
    await commitAndPush(t.alice, 'team');
    await commitAll(root, 'mine');
    await git(root, ['fetch', '-q']);
    await repos.init();
    actions = new Actions(repos, { clear() {} } as any, log);
    await actions.pull(root);
  }
  const mergeEditors = () => stub.commandsRun.filter((c: any) => c.id === 'git.openMergeEditor').map((c: any) => c.args[0].fsPath.split(/[\\/]/).pop());

  test('after a pull the Merge Editor opens the first text file, never a binary one', async () => {
    await conflict({ 'a.bin': [BIN(1), BIN(2)], 'z.txt': ['mine\n', 'team\n'] });
    assert.deepEqual(mergeEditors(), ['z.txt']);
  });

  test('only binary files: no Merge Editor, and no button for it', async () => {
    const offered: string[] = [];
    stub.hooks.answer = (_t: string, buttons: string[]) => void offered.push(...buttons);
    await conflict({ 'a.bin': [BIN(1), BIN(2)] });
    assert.deepEqual(mergeEditors(), []);
    assert.ok(!offered.includes('Open Merge Editor'), offered.join());
    await actions.conflicts.openMergeEditor(root, 'a.bin');
    assert.deepEqual(mergeEditors(), []);
    assert.match(stub.shown.at(-1).text, /a\.bin/);
  });

  test('a file that cannot be opened is explained and logged, not silent', async () => {
    await conflict({ 'z.txt': ['mine\n', 'team\n'] });
    stub.hooks.openText = async () => {
      throw new Error('cannot be opened as text');
    };
    stub.hooks.command = async () => {
      throw new Error('no merge editor');
    };
    for (const open of [() => actions.conflicts.openFile(root, 'z.txt'), () => actions.conflicts.openMergeEditor(root, 'z.txt')]) {
      stub.shown.length = logged.length = 0;
      await open();
      assert.equal(stub.shown.length, 1);
      assert.match(stub.shown[0].text, /z\.txt/);
      assert.match(logged.join('\n'), /cannot be opened as text/);
    }
  });

  test('"use my version" settles the file and refreshes the view', async () => {
    await conflict({ 'a.bin': [BIN(1), BIN(2)] });
    await actions.conflicts.chooseSide(root, 'a.bin', 'mine');
    assert.deepEqual(repos.get(root)?.snapshot?.conflict?.files, []);
  });

  test('.DS_Store is untracked only after a yes', async () => {
    await conflict({ '.DS_Store': [BIN(1), BIN(2)] });
    await actions.conflicts.untrackDsStore(root);
    assert.deepEqual(repos.get(root)?.snapshot?.conflict?.files, ['.DS_Store']);
    stub.hooks.answer = (_t: string, buttons: string[]) => buttons[0];
    await actions.conflicts.untrackDsStore(root);
    assert.deepEqual(repos.get(root)?.snapshot?.conflict?.files, []);
  });
});

test('Pull pressed twice while a check is running pulls once', async () => {
  write(t.alice, 'new.txt', 'x\n');
  await commitAndPush(t.alice, 'new');
  await repos.init();
  await repos.refresh(root, { fetch: false });
  const actions = new Actions(repos, { clear() {} } as any, log);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  void repos.withLock(root, () => held);
  const first = actions.pull(root);
  assert.equal(repos.get(root)?.phase, 'pulling', 'shown right away');
  const second = actions.pull(root);
  release();
  assert.equal((await first)?.kind, 'ok');
  assert.equal(await second, undefined);
  assert.equal(repos.get(root)?.phase, 'idle');
});
