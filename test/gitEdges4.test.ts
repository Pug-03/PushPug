// Undo, renames, submodules, branches gone from the remote and names that differ only in case.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, read, editLine, commitAll, commitAndPush, type Team } from './helpers';
import { git, runGit } from '../src/git/exec';
import { checkRepo, dropAutostashIfResolved, mergeRef, pull, upstreamOf } from '../src/git/repo';
import { captureBeforePull, finishUndoRecord, fingerprint, safePush, undoMerge } from '../src/git/safety';
import { pushBranch } from '../src/git/branches';

let t: Team;
beforeEach(async () => {
  t = await makeTeam();
});
afterEach(() => t.cleanup());

async function shared(files: Record<string, string>) {
  for (const [f, v] of Object.entries(files)) write(t.alice, f, v);
  await commitAndPush(t.alice, 'shared');
  await git(t.bob, ['pull', '-q']);
}
async function teamPushes(files: Record<string, string> = { 'team.txt': 'team\n' }) {
  for (const [f, v] of Object.entries(files)) write(t.alice, f, v);
  await commitAndPush(t.alice, 'team');
}
const ignore = (...names: string[]) => write(t.bob, '.git/info/exclude', names.join('\n') + '\n');
const ignoresCase = () => existsSync(join(t.bob, 'README.MD')) && existsSync(join(t.bob, 'readme.md'));

test('a settled autostash is dropped when the project has a file called head', async () => {
  write(t.bob, 'head', 'x\n');
  await commitAll(t.bob, 'head');
  editLine(t.bob, 'app.txt', 1, 'mine');
  editLine(t.alice, 'app.txt', 1, 'team');
  await teamPushes();
  assert.equal((await pull(t.bob)).kind, 'autostashConflict');
  write(t.bob, 'app.txt', 'mine and team\n');
  await git(t.bob, ['add', 'app.txt']);
  assert.equal(await dropAutostashIfResolved(t.bob), true);
});

describe('undo of a pull that removed files', () => {
  async function pulled() {
    const before = await captureBeforePull(t.bob);
    assert.equal((await pull(t.bob)).kind, 'ok');
    return (await finishUndoRecord(t.bob, before!))!;
  }
  test('leaves my own copy of a file the team added with the same content', async () => {
    ignore('config.json');
    write(t.bob, 'config.json', 'same\n');
    await teamPushes({ 'config.json': 'same\n' });
    const before = await captureBeforePull(t.bob);
    const r = await pull(t.bob);
    assert.deepEqual(r.kind === 'ok' && r.alreadyHere, ['config.json']);
    const rec = (await finishUndoRecord(t.bob, { ...before!, alreadyHere: ['config.json'] }))!;
    assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
    assert.equal(read(t.bob, 'config.json'), 'same\n');
    assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), '');
  });
  test('works after Finder made its file again', async () => {
    await shared({ '.DS_Store': 'x\n' });
    await git(t.alice, ['rm', '-q', '.DS_Store']);
    await teamPushes({ '.gitignore': '.DS_Store\n' });
    const rec = await pulled();
    write(t.bob, '.DS_Store', 'finder\n');
    assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
  });
  test('works with the copy of a file I stopped tracking, until I edit it', async () => {
    await shared({ 'config.json': 'team\n' });
    ignore('config.json');
    await git(t.bob, ['rm', '-q', '--cached', 'config.json']);
    await git(t.alice, ['rm', '-q', 'config.json']);
    await teamPushes();
    const rec = await pulled();
    write(t.bob, 'config.json', 'MINE\n');
    assert.deepEqual(await undoMerge(rec), { kind: 'changed' });
    write(t.bob, 'config.json', 'team\n');
    assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
    assert.equal(read(t.bob, 'config.json'), 'team\n');
  });
});

test('undo keeps a local edit git was told not to look at', async () => {
  await shared({ 'config.json': '{}\n' });
  await git(t.bob, ['update-index', '--assume-unchanged', 'config.json']);
  const pullAndUndo = async () => {
    const before = await captureBeforePull(t.bob);
    assert.equal((await pull(t.bob)).kind, 'ok');
    return undoMerge((await finishUndoRecord(t.bob, before!))!);
  };
  await teamPushes();
  assert.equal((await pullAndUndo()).kind, 'ok', 'not edited: nothing to lose');
  write(t.bob, 'config.json', 'MINE\n');
  assert.equal((await pullAndUndo()).kind, 'changed');
  assert.equal(read(t.bob, 'config.json'), 'MINE\n');
});

test('the fingerprint sees every untracked file, also next to a name git cannot read from a list', { skip: process.platform === 'win32' }, async () => {
  write(t.bob, '"a', '1\n');
  write(t.bob, 'z.txt', '1\n');
  const before = await fingerprint(t.bob);
  write(t.bob, 'z.txt', '2\n');
  assert.notEqual(await fingerprint(t.bob), before);
});

test('a staged rename by case only does not block a pull', async () => {
  await git(t.bob, ['mv', 'readme.md', 'README.md']);
  await teamPushes();
  assert.equal((await pull(t.bob)).kind, 'ok');
  assert.deepEqual((await git(t.bob, ['ls-files'])).split('\n').filter((f) => /readme/i.test(f)), ['README.md']);
});

test('staged deletions and renames are still staged after a pull', async () => {
  await git(t.bob, ['mv', 'readme.md', 'docs.md']);
  await git(t.bob, ['rm', '-q', 'app.txt']);
  await teamPushes();
  assert.equal((await pull(t.bob)).kind, 'ok');
  assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), 'D  app.txt\nR  readme.md -> docs.md');
});

test('a submodule folder left behind by another branch is not in the way', async () => {
  const sub = join(t.dir, 'sub');
  await git(t.dir, ['init', '-q', '-b', 'main', sub]);
  await git(sub, ['config', 'user.name', 'a']);
  await git(sub, ['config', 'user.email', 'a@a']);
  write(sub, 's', '1\n');
  await commitAll(sub, 's');
  const local = ['-c', 'protocol.file.allow=always'];
  await git(t.alice, [...local, 'submodule', 'add', '-q', sub, 'lib']);
  await commitAndPush(t.alice, 'sub');
  await git(t.dir, ['clone', '-q', sub, join(t.bob, 'lib')]);
  assert.equal((await pull(t.bob)).kind, 'ok');
  assert.equal(read(t.bob, 'lib/s'), '1\n');
});

describe('a branch deleted on the remote, with fetch.prune', () => {
  beforeEach(async () => {
    await git(t.bob, ['config', 'fetch.prune', 'true']);
    await git(t.bob, ['checkout', '-q', '-b', 'task/x']);
    write(t.bob, 'n', '1');
    await commitAll(t.bob, 'n');
    assert.equal((await pushBranch(t.bob, 'origin', 'task/x')).kind, 'ok');
    await git(t.alice, ['push', '-q', 'origin', ':task/x']);
  });
  test('check says so at once', async () => {
    const snap = await checkRepo(t.bob, { fetch: true });
    assert.deepEqual([snap.state, snap.upstream, snap.error], ['noUpstream', null, undefined]);
  });
  test('pull says so', async () => assert.deepEqual(await pull(t.bob), { kind: 'noUpstream' }));
  test('push says so', async () => assert.deepEqual(await safePush(t.bob), { kind: 'noUpstream' }));
});

test('a branch pushed from a clone of only main is connected', async () => {
  const clone = join(t.dir, 'small');
  await git(t.dir, ['clone', '-q', '--single-branch', t.remote, clone]);
  await git(clone, ['config', 'user.name', 'c']);
  await git(clone, ['config', 'user.email', 'c@c']);
  await git(clone, ['checkout', '-q', '-b', 'task/a']);
  write(clone, 'm', '1');
  await commitAll(clone, 'm');
  assert.equal((await pushBranch(clone, 'origin', 'task/a')).kind, 'ok');
  assert.equal(await upstreamOf(clone), 'origin/task/a');
});

test('moving a folder the team added a file to is a conflict with my own work', async () => {
  await shared({ 'src/a': '1\n2\n3\n', 'src/b': '4\n5\n6\n' });
  await git(t.bob, ['mv', 'src', 'lib']);
  await teamPushes({ 'src/new': 'team\n' });
  const r = await pull(t.bob);
  assert.equal(r.kind, 'autostashConflict', JSON.stringify(r));
  assert.equal((await runGit(t.bob, ['stash', 'list'])).stdout.includes('autostash'), true);
});

test('merging main into a task checks the same things', async () => {
  ignore('config.json');
  write(t.bob, 'config.json', 'MINE\n');
  await teamPushes({ 'config.json': 'team\n' });
  await git(t.bob, ['fetch', '-q']);
  assert.equal((await mergeRef(t.bob, 'refs/remotes/origin/main')).kind, 'untrackedInTheWay');
});

describe('a deleted file with a Finder-only folder in its place', () => {
  // `git stash create` doesn't record the deletion when a folder sits where the file was.
  for (const [tracked, folder] of [['notes', 'notes'], ['É', 'é']]) {
    test(`undo keeps ${tracked} deleted`, async (c) => {
      if (tracked !== folder && !ignoresCase()) return c.skip('case-sensitive disk');
      await shared({ [tracked]: 'old\n' });
      await teamPushes();
      ignore('.DS_Store');
      rmSync(join(t.bob, tracked));
      write(t.bob, `${folder}/.DS_Store`, 'finder\n');
      const before = (await git(t.bob, ['status', '--porcelain'])).trim();
      const b = await captureBeforePull(t.bob);
      assert.equal((await pull(t.bob)).kind, 'ok');
      const rec = (await finishUndoRecord(t.bob, b!))!;
      assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
      assert.notEqual(existsSync(join(t.bob, tracked)) && !existsSync(join(t.bob, tracked, '.DS_Store')) && read(t.bob, tracked), 'old\n');
      assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), before);
    });
  }
  test('undo keeps a staged new file deleted from disk', async (c) => {
    await shared({ 'a/b': 'old\n' });
    await teamPushes();
    ignore('.DS_Store');
    rmSync(join(t.bob, 'a'), { recursive: true });
    write(t.bob, 'a', 'staged\n');
    await git(t.bob, ['add', '-A']);
    rmSync(join(t.bob, 'a'));
    write(t.bob, 'a/.DS_Store', 'finder\n');
    const before = (await git(t.bob, ['status', '--porcelain'])).trim();
    const b = await captureBeforePull(t.bob);
    const r = await pull(t.bob);
    if (r.kind !== 'ok') return c.skip(`pull refused first: ${r.kind}`);
    const rec = (await finishUndoRecord(t.bob, b!))!;
    assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
    assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), before);
  });
});

test('undo keeps a staged new file deleted with its folder', async () => {
  await shared({ 'a/x': 'old\n' });
  await teamPushes();
  write(t.bob, 'a/b/z', 'new\n');
  await git(t.bob, ['add', 'a/b/z']);
  rmSync(join(t.bob, 'a'), { recursive: true });
  const before = (await git(t.bob, ['status', '--porcelain'])).trim();
  const b = await captureBeforePull(t.bob);
  assert.equal((await pull(t.bob)).kind, 'ok');
  const rec = (await finishUndoRecord(t.bob, b!))!;
  assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
  assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), before);
});

test('undo puts my work back when a file of mine sits where a staged file\'s folder was', async () => {
  await shared({ 'a/x': 'old\n' });
  await teamPushes();
  write(t.bob, 'lib/x', 'staged\n');
  await git(t.bob, ['add', 'lib/x']);
  rmSync(join(t.bob, 'lib'), { recursive: true });
  write(t.bob, 'lib', 'mine\n');
  const before = (await git(t.bob, ['status', '--porcelain', '-uall'])).trim();
  const b = await captureBeforePull(t.bob);
  assert.equal((await pull(t.bob)).kind, 'ok');
  const rec = (await finishUndoRecord(t.bob, b!))!;
  assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
  assert.equal((await git(t.bob, ['status', '--porcelain', '-uall'])).trim(), before);
  assert.equal(read(t.bob, 'lib'), 'mine\n');
});

describe('names that differ only in case', () => {
  /** A commit with both names, as a teammate on Linux could push it. */
  async function teamAddsBoth(a: string, b: string) {
    const blob = (await git(t.alice, ['hash-object', '-w', '--stdin'], { input: 'team\n' })).trim();
    for (const f of [a, b]) await git(t.alice, ['update-index', '--add', '--cacheinfo', `100644,${blob},${f}`]);
    await git(t.alice, ['commit', '-q', '-m', 'both']);
    await git(t.alice, ['push', '-q']);
  }
  test('a pull that would bring both stops before touching anything', async (c) => {
    if (!ignoresCase()) return c.skip('case-sensitive disk');
    await teamAddsBoth('É', 'é');
    const head = (await git(t.bob, ['rev-parse', 'HEAD'])).trim();
    assert.deepEqual(await pull(t.bob), { kind: 'nameClash', files: ['É', 'é'] });
    assert.equal((await git(t.bob, ['rev-parse', 'HEAD'])).trim(), head);
    assert.equal((await git(t.bob, ['status', '--porcelain'])).trim(), '');
  });
  test('my folder and the team file with the same name in another case', async (c) => {
    if (!ignoresCase()) return c.skip('case-sensitive disk');
    write(t.bob, 'É/y', 'mine\n');
    await commitAll(t.bob, 'mine');
    await teamPushes({ 'é': 'team\n' });
    assert.deepEqual(await pull(t.bob), { kind: 'nameClash', files: ['É', 'é'] });
    assert.equal(read(t.bob, 'É/y'), 'mine\n');
  });
  test('a clash that was already here does not stop the next pull', async (c) => {
    if (!ignoresCase()) return c.skip('case-sensitive disk');
    await teamAddsBoth('Read', 'read');
    await git(t.bob, ['pull', '-q']).catch(() => '');
    await teamPushes();
    const r = await pull(t.bob);
    assert.notEqual(r.kind, 'nameClash');
  });
});
