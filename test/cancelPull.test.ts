// Cancelling a pull that stopped at a conflict: back to how it was before, uncommitted work included.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, read, editLine, commitAll, commitAndPush, type Team } from './helpers';
import { git } from '../src/git/exec';
import { finishMerge, mergeRef, pull, type PullResult } from '../src/git/repo';
import { getConflictState } from '../src/git/conflicts';
import { captureBeforePull, captureConflict, cancelPull } from '../src/git/safety';

let t: Team;
beforeEach(async () => {
  t = await makeTeam();
});
afterEach(() => t.cleanup());

async function teamEdits(line: string) {
  editLine(t.alice, 'app.txt', 1, line);
  await commitAndPush(t.alice, 'team');
}
/** Pull, expecting a conflict; returns what cancelling needs. */
async function conflictedPull(kind: PullResult['kind']) {
  const before = await captureBeforePull(t.bob);
  assert.ok(before);
  const r = await pull(t.bob);
  assert.equal(r.kind, kind);
  const rec = await captureConflict(t.bob, before, '@{u}');
  assert.ok(rec);
  return rec;
}
const status = async () => (await git(t.bob, ['status', '--porcelain'])).trim();
const stashes = async () => (await git(t.bob, ['stash', 'list'])).trim();

test('cancels a merge conflict and puts staged and unstaged work back', async () => {
  editLine(t.bob, 'app.txt', 1, 'my commit');
  await commitAll(t.bob, 'mine');
  write(t.bob, 'notes.txt', 'staged\n');
  await git(t.bob, ['add', 'notes.txt']);
  write(t.bob, 'readme.md', 'unstaged edit\n');
  write(t.bob, 'scratch.txt', 'untracked\n');
  const head = (await git(t.bob, ['rev-parse', 'HEAD'])).trim();
  const statusBefore = await status();
  await teamEdits('team');
  const rec = await conflictedPull('mergeConflict');
  assert.deepEqual(await cancelPull(rec), { kind: 'ok' });
  assert.equal(await getConflictState(t.bob), null);
  assert.equal((await git(t.bob, ['rev-parse', 'HEAD'])).trim(), head);
  assert.equal(await status(), statusBefore);
  assert.equal(read(t.bob, 'readme.md'), 'unstaged edit\n');
  assert.equal(read(t.bob, 'scratch.txt'), 'untracked\n');
  assert.equal(await stashes(), '', 'no autostash left behind');
});

test('cancels a conflict with uncommitted work and takes the merge back out', async () => {
  const head = (await git(t.bob, ['rev-parse', 'HEAD'])).trim();
  editLine(t.bob, 'app.txt', 1, 'mine, not committed');
  await teamEdits('team');
  const rec = await conflictedPull('autostashConflict');
  assert.deepEqual(await cancelPull(rec), { kind: 'ok' });
  assert.equal(await getConflictState(t.bob), null);
  assert.equal((await git(t.bob, ['rev-parse', 'HEAD'])).trim(), head);
  assert.equal(await status(), 'M app.txt');
  assert.match(read(t.bob, 'app.txt'), /mine, not committed/);
  assert.equal(await stashes(), '', 'the autostash entry is gone');
});

test('asks first when I already edited a conflicted file, then cancels', async () => {
  editLine(t.bob, 'app.txt', 1, 'my commit');
  await commitAll(t.bob, 'mine');
  const head = (await git(t.bob, ['rev-parse', 'HEAD'])).trim();
  await teamEdits('team');
  const rec = await conflictedPull('mergeConflict');
  write(t.bob, 'app.txt', 'half fixed\n');
  await git(t.bob, ['add', 'app.txt']);
  assert.deepEqual(await cancelPull(rec), { kind: 'edited', files: ['app.txt'] });
  assert.equal(read(t.bob, 'app.txt'), 'half fixed\n', 'nothing changed yet');
  assert.deepEqual(await cancelPull(rec, { discardEdits: true }), { kind: 'ok' });
  assert.equal((await git(t.bob, ['rev-parse', 'HEAD'])).trim(), head);
  assert.equal(await status(), '');
});

test('refuses when I changed a file that has no conflict', async () => {
  editLine(t.bob, 'app.txt', 1, 'my commit');
  await commitAll(t.bob, 'mine');
  await teamEdits('team');
  const rec = await conflictedPull('mergeConflict');
  write(t.bob, 'new.txt', 'work since the pull\n');
  assert.deepEqual(await cancelPull(rec, { discardEdits: true }), { kind: 'changed' });
  assert.equal(read(t.bob, 'new.txt'), 'work since the pull\n');
  assert.ok(await getConflictState(t.bob), 'the conflict is still there');
});

test('says the conflict is gone once the merge is finished', async () => {
  editLine(t.bob, 'app.txt', 1, 'my commit');
  await commitAll(t.bob, 'mine');
  await teamEdits('team');
  const rec = await conflictedPull('mergeConflict');
  write(t.bob, 'app.txt', 'fixed\n');
  await git(t.bob, ['add', 'app.txt']);
  assert.equal((await finishMerge(t.bob)).kind, 'ok');
  assert.deepEqual(await cancelPull(rec, { discardEdits: true }), { kind: 'gone' });
  assert.equal(read(t.bob, 'app.txt'), 'fixed\n');
});

test('keeps a file I deleted from disk deleted', async () => {
  editLine(t.bob, 'app.txt', 1, 'my commit');
  await commitAll(t.bob, 'mine');
  rmSync(join(t.bob, 'readme.md'));
  await teamEdits('team');
  const statusBefore = await status();
  const rec = await conflictedPull('mergeConflict');
  assert.deepEqual(await cancelPull(rec), { kind: 'ok' });
  assert.equal(await status(), statusBefore);
  assert.equal(existsSync(join(t.bob, 'readme.md')), false);
});

test('keeps my own untracked copy of a file the team added', async () => {
  editLine(t.bob, 'app.txt', 1, 'my commit');
  await commitAll(t.bob, 'mine');
  write(t.bob, '.git/info/exclude', 'config.json\n');
  write(t.bob, 'config.json', 'same\n');
  write(t.alice, 'config.json', 'same\n');
  await teamEdits('team');
  const before = await captureBeforePull(t.bob);
  const r = await pull(t.bob);
  assert.equal(r.kind, 'mergeConflict');
  assert.deepEqual(r.kind === 'mergeConflict' && r.alreadyHere, ['config.json']);
  const rec = await captureConflict(t.bob, { ...before!, alreadyHere: r.kind === 'mergeConflict' ? r.alreadyHere : [] }, '@{u}');
  assert.deepEqual(await cancelPull(rec!), { kind: 'ok' });
  assert.equal(read(t.bob, 'config.json'), 'same\n');
  assert.equal(await status(), '');
});

test('cancels a conflict from merging main into my branch', async () => {
  await git(t.bob, ['checkout', '-q', '-b', 'task']);
  editLine(t.bob, 'app.txt', 1, 'task work');
  await commitAll(t.bob, 'task');
  const head = (await git(t.bob, ['rev-parse', 'HEAD'])).trim();
  await teamEdits('team');
  await git(t.bob, ['fetch', '-q']);
  const before = await captureBeforePull(t.bob);
  assert.equal((await mergeRef(t.bob, 'origin/main')).kind, 'mergeConflict');
  const rec = await captureConflict(t.bob, before!, 'origin/main');
  assert.deepEqual(await cancelPull(rec!), { kind: 'ok' });
  assert.equal((await git(t.bob, ['rev-parse', 'HEAD'])).trim(), head);
  assert.equal(await status(), '');
});
