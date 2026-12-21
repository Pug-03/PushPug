// More situations around a pull: files git doesn't track, hooks, and leftovers in the config.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, read, editLine, commitAll, commitAndPush, type Team } from './helpers';
import { git, runGit } from '../src/git/exec';
import { checkRepo, finishMerge, pull } from '../src/git/repo';
import { chooseSide, topStash, unmergedFiles } from '../src/git/conflicts';
import { captureBeforePull, finishUndoRecord, undoMerge } from '../src/git/safety';
import { trackRemoteBranch } from '../src/git/branches';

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
const ignore = (...names: string[]) => write(t.bob, '.git/info/exclude', names.join('\n') + '\n');
const tracked = async (f: string) => (await git(t.bob, ['ls-files', f])).trim() !== '';

describe('ignored files are not overwritten by a pull', () => {
  test('when the team edits a file bob stopped tracking', async () => {
    await shared({ 'config.json': 'team 1\n' });
    ignore('config.json');
    await git(t.bob, ['rm', '-q', '--cached', 'config.json']);
    await git(t.bob, ['commit', '-q', '-m', 'stop tracking']);
    write(t.bob, 'config.json', 'MY SECRET\n');
    write(t.alice, 'config.json', 'team 2\n');
    await commitAndPush(t.alice, 'edit');
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['config.json'] });
    assert.equal(read(t.bob, 'config.json'), 'MY SECRET\n');
  });

  test('but a file bob renamed to config.example.json keeps merging there', async () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n';
    await shared({ 'config.json': lines });
    await git(t.bob, ['mv', 'config.json', 'config.example.json']);
    await git(t.bob, ['commit', '-q', '-m', 'rename']);
    ignore('config.json');
    write(t.bob, 'config.json', 'MINE\n');
    editLine(t.alice, 'config.json', 3, 'team');
    await commitAndPush(t.alice, 'edit');
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal(read(t.bob, 'config.json'), 'MINE\n');
    assert.match(read(t.bob, 'config.example.json'), /team/);
  });

  test('when a folder was renamed, or a nested repository is in the way', async () => {
    await shared({ 'old/a.txt': 'a\n', 'old/b.txt': 'b\n' });
    await git(t.bob, ['mv', 'old', 'new']);
    await git(t.bob, ['commit', '-q', '-m', 'rename folder']);
    ignore('conf', 'lib');
    write(t.bob, 'new/conf', 'MINE\n');
    await git(t.dir, ['init', '-q', join(t.bob, 'lib')]);
    write(t.bob, 'lib/x', 'MINE\n');
    write(t.alice, 'old/conf', 'team\n');
    write(t.alice, 'lib/x', 'team\n');
    await commitAndPush(t.alice, 'add');
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['lib/x', 'new/conf'] });
  });

  test('thousands of identical files are compared quickly', async () => {
    ignore('dist');
    for (let i = 0; i < 1500; i++) for (const repo of [t.alice, t.bob]) write(repo, `dist/${i}.js`, `${i}\n`);
    await commitAndPush(t.alice, 'track dist');
    const start = Date.now();
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.ok(Date.now() - start < 8000, `${Date.now() - start} ms`);
  });
});

describe('files bob stopped tracking but has not committed', () => {
  beforeEach(() => shared({ 'c.txt': 'c\n' }));

  test('stay untracked when a conflict is finished later', async () => {
    ignore('c.txt');
    await git(t.bob, ['rm', '-q', '--cached', 'c.txt']);
    editLine(t.alice, 'app.txt', 2, 'team');
    await commitAndPush(t.alice, 'team');
    editLine(t.bob, 'app.txt', 2, 'mine');
    await git(t.bob, ['commit', '-q', '-m', 'mine', 'app.txt']);
    await git(t.bob, ['rm', '-q', '--cached', '--ignore-unmatch', 'c.txt']);
    assert.equal((await pull(t.bob)).kind, 'mergeConflict');
    await chooseSide(t.bob, 'app.txt', 'mine');
    assert.equal((await finishMerge(t.bob)).kind, 'ok');
    assert.equal(await tracked('c.txt'), false);
    assert.equal(read(t.bob, 'c.txt'), 'c\n');
  });

  test('stay on disk when the team deletes them', async () => {
    ignore('c.txt');
    await git(t.bob, ['rm', '-q', '--cached', 'c.txt']);
    await git(t.alice, ['rm', '-q', 'c.txt']);
    await commitAndPush(t.alice, 'delete');
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal(await tracked('c.txt'), false);
    assert.equal(read(t.bob, 'c.txt'), 'c\n');
  });

  test('without an ignore rule git cannot set them aside: say so, change nothing', async () => {
    await git(t.bob, ['rm', '-q', '--cached', 'c.txt']);
    editLine(t.bob, 'app.txt', 5, 'mine');
    assert.equal((await pull(t.bob)).kind, 'upToDate');
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedByYou', files: ['c.txt'] });
    assert.equal(existsSync(join(t.bob, '.git/MERGE_AUTOSTASH')), false);
    assert.match(read(t.bob, 'app.txt'), /mine/);
  });

  test('a file really deleted stays deleted', async () => {
    await git(t.bob, ['rm', '-q', 'c.txt']);
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal(existsSync(join(t.bob, 'c.txt')), false);
  });
});

test('a branch deleted on the remote does not break later pulls of a single-branch clone', async () => {
  const solo = join(t.dir, 'solo');
  await git(t.alice, ['push', '-q', 'origin', 'main:task/x']);
  await git(t.dir, ['clone', '-q', '--single-branch', '-b', 'main', t.remote, solo]);
  await git(solo, ['checkout', '-q', '--no-track', '-b', 'task/x']);
  assert.equal(await trackRemoteBranch(solo, 'origin', 'task/x'), true);
  await git(t.remote, ['branch', '-D', 'task/x']);
  await git(solo, ['checkout', '-q', 'main']);
  assert.equal((await checkRepo(solo, { fetch: true })).state, 'upToDate');
});

test('connecting a branch that fails leaves the config as it was', async () => {
  const config = () => git(t.bob, ['config', '--get-all', 'remote.origin.fetch']);
  const before = await config();
  await git(t.bob, ['checkout', '-q', '--no-track', '-b', 'nowhere']);
  assert.equal(await trackRemoteBranch(t.bob, 'origin', 'nowhere'), false);
  await git(t.bob, ['remote', 'set-url', 'origin', join(t.dir, 'gone.git')]);
  assert.equal(await trackRemoteBranch(t.bob, 'origin', 'nowhere'), false);
  assert.equal(await config(), before);
});

test('my uncommitted deletion against a renamed and edited file is an autostash conflict', async () => {
  await shared({ 'a.txt': 'a\nb\nc\nd\ne\nf\n' });
  await git(t.alice, ['mv', 'a.txt', 'b.txt']);
  editLine(t.alice, 'b.txt', 3, 'team');
  await commitAndPush(t.alice, 'rename');
  rmSync(join(t.bob, 'a.txt'));
  assert.equal((await pull(t.bob)).kind, 'autostashConflict');
  assert.ok((await unmergedFiles(t.bob)).length);
});

test('undo works after a teammate changed only the case of a folder name', async () => {
  await shared({ 'src/a.js': 'a\n' });
  await git(t.alice, ['mv', 'src', 'tmp']);
  await git(t.alice, ['mv', 'tmp', 'Src']);
  await commitAndPush(t.alice, 'case');
  const before = await captureBeforePull(t.bob);
  assert.equal((await pull(t.bob)).kind, 'ok');
  const rec = (await finishUndoRecord(t.bob, before!))!;
  assert.deepEqual(await undoMerge(rec), { kind: 'ok' });
});

test('work a hook kept git from putting back is reported, not called a clean pull', { skip: process.platform === 'win32' }, async () => {
  write(t.alice, 'n.txt', 'n\n');
  await commitAndPush(t.alice, 'n');
  write(t.bob, '.git/hooks/post-merge', '#!/bin/sh\necho hook > app.txt\n');
  chmodSync(join(t.bob, '.git/hooks/post-merge'), 0o755);
  editLine(t.bob, 'app.txt', 2, 'mine');
  const r = await pull(t.bob);
  assert.equal(r.kind === 'ok' && r.stashKept, true);
  assert.equal((await topStash(t.bob))?.subject, 'autostash');
  assert.ok((await runGit(t.bob, ['show', 'stash@{0}:app.txt'])).stdout.includes('mine'));
});

test("only the team's commits are counted, not the merge commit", async () => {
  write(t.alice, 'n.txt', 'n\n');
  await commitAndPush(t.alice, 'n');
  write(t.bob, 'm.txt', 'm\n');
  await commitAll(t.bob, 'm');
  const r = await pull(t.bob);
  assert.equal(r.kind === 'ok' && r.pulled, 1);
});
