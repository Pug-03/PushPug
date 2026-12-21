// "Save my work and send": committing everything at once, against real repos.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, editLine, commitAndPush, type Team } from './helpers';
import { git } from '../src/git/exec';
import { localChanges, saveAll } from '../src/git/save';
import { pull } from '../src/git/repo';
import { suggestMessage } from '../src/core/commitMessage';

let t: Team;
beforeEach(async () => {
  t = await makeTeam();
});
afterEach(() => t.cleanup());

const status = async () => (await git(t.bob, ['status', '--porcelain', '--untracked-files=all'])).trim();
const subject = async () => (await git(t.bob, ['log', '-1', '--format=%s'])).trim();

test('commits new, changed, deleted and staged files in one go', async () => {
  editLine(t.bob, 'app.txt', 1, 'changed');
  write(t.bob, 'src/new.ts', 'new\n');
  rmSync(join(t.bob, 'readme.md'));
  write(t.bob, 'staged.txt', 's\n');
  await git(t.bob, ['add', 'staged.txt']);
  const changes = await localChanges(t.bob);
  assert.equal(changes.length, 4);
  assert.equal(suggestMessage(changes), 'Add 2 files, update 1 file, remove 1 file');
  const r = await saveAll(t.bob, 'Save everything');
  assert.equal(r.kind, 'ok');
  assert.equal(await status(), '');
  assert.equal(await subject(), 'Save everything');
});

test('leaves out what I said, and keeps it on disk', async () => {
  write(t.bob, '.env', 'TOKEN=1\n');
  write(t.bob, 'a.txt', 'a\n');
  const r = await saveAll(t.bob, 'Add a.txt', ['.env']);
  assert.equal(r.kind, 'ok');
  assert.equal(await status(), '?? .env');
  assert.doesNotMatch(await git(t.bob, ['show', '--name-only', '--format=', 'HEAD']), /\.env/);
});

test('nothing to save, or only what was left out', async () => {
  assert.deepEqual(await saveAll(t.bob, 'x'), { kind: 'nothing' });
  write(t.bob, '.env', 'TOKEN=1\n');
  assert.deepEqual(await saveAll(t.bob, 'x', ['.env']), { kind: 'nothing' });
  assert.equal(await status(), '?? .env');
});

test('refuses in the middle of a conflict', async () => {
  editLine(t.alice, 'app.txt', 1, 'team');
  await commitAndPush(t.alice, 'team');
  editLine(t.bob, 'app.txt', 1, 'mine');
  assert.equal((await pull(t.bob)).kind, 'autostashConflict');
  assert.deepEqual(await saveAll(t.bob, 'x'), { kind: 'conflict' });
});

test('a commit hook that says no is reported, and nothing is lost', async () => {
  write(t.bob, '.git/hooks/pre-commit', '#!/bin/sh\necho "lint failed" >&2\nexit 1\n');
  chmodSync(join(t.bob, '.git/hooks/pre-commit'), 0o755);
  write(t.bob, 'a.txt', 'a\n');
  const r = await saveAll(t.bob, 'x');
  if (process.platform !== 'win32') {
    assert.equal(r.kind, 'error');
    assert.match(r.kind === 'error' ? r.message : '', /lint failed/);
  }
  assert.match(await status(), /a\.txt/);
});

test('leaving a file out works before the first commit too', async () => {
  const fresh = join(t.dir, 'fresh');
  await git(t.dir, ['init', '-q', '-b', 'main', fresh]);
  await git(fresh, ['config', 'user.name', 'B']);
  await git(fresh, ['config', 'user.email', 'b@x']);
  write(fresh, 'a.txt', 'a\n');
  write(fresh, '.env', 'x\n');
  assert.equal((await saveAll(fresh, 'First', ['.env'])).kind, 'ok');
  assert.equal((await git(fresh, ['status', '--porcelain'])).trim(), '?? .env');
});
