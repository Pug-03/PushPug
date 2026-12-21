// Local work that git itself would overwrite, and branches that are gone or only half known.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, read, commitAll, commitAndPush, type Team } from './helpers';
import { git } from '../src/git/exec';
import { pull } from '../src/git/repo';
import { captureBeforePull, finishUndoRecord, undoMerge } from '../src/git/safety';
import { startTask, switchToBase, taskBase } from '../src/git/branches';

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

describe('a file that became a folder, or the reverse', () => {
  test('is not deleted by a pull', async () => {
    await shared({ utils: 'u\n', 'lib/a': 'a\n', staged: 's\n' });
    rmSync(join(t.bob, 'utils'));
    write(t.bob, 'utils/index.js', 'MINE\n');
    rmSync(join(t.bob, 'lib'), { recursive: true });
    write(t.bob, 'lib', 'MINE\n');
    await git(t.bob, ['rm', '-q', 'staged']);
    write(t.bob, 'staged/x', 'MINE\n');
    assert.deepEqual(await pull(t.bob), { kind: 'upToDate' }, 'nothing incoming: nothing in the way');
    await teamPushes();
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['lib', 'staged', 'utils'] });
    for (const f of ['utils/index.js', 'lib', 'staged/x']) assert.equal(read(t.bob, f), 'MINE\n');
  });

  test('is fine once it is staged, and a deleted file is just deleted', async () => {
    await shared({ utils: 'u\n', gone: 'g\n' });
    rmSync(join(t.bob, 'gone'));
    rmSync(join(t.bob, 'utils'));
    write(t.bob, 'utils/index.js', 'MINE\n');
    await git(t.bob, ['add', '-A', 'utils']);
    await teamPushes();
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal(read(t.bob, 'utils/index.js'), 'MINE\n');
    assert.equal(existsSync(join(t.bob, 'gone')), false);
  });

  test('is not replaced by undo', async () => {
    await shared({ 'cache/a': '1\n' });
    ignore('cache');
    await git(t.alice, ['rm', '-rq', 'cache']);
    await commitAndPush(t.alice, 'rm');
    const before = await captureBeforePull(t.bob);
    assert.equal((await pull(t.bob)).kind, 'ok');
    const rec = (await finishUndoRecord(t.bob, before!))!;
    write(t.bob, 'cache', 'MINE\n');
    assert.equal((await undoMerge(rec)).kind, 'changed');
    assert.equal(read(t.bob, 'cache'), 'MINE\n');
  });
});

describe('ignored files', () => {
  test('survive starting a task and going back to main', async () => {
    ignore('config.json');
    write(t.bob, 'config.json', 'MINE\n');
    await teamPushes({ 'config.json': 'team\n' });
    const base = (await taskBase(t.bob))!;
    assert.deepEqual(await startTask(t.bob, 'task/a', base), { kind: 'localChanges', files: ['config.json'] });
    await git(t.bob, ['checkout', '-q', '-b', 'task/b']);
    await git(t.bob, ['branch', '-f', 'main', 'origin/main']);
    assert.deepEqual(await switchToBase(t.bob, base), { kind: 'localChanges', files: ['config.json'] });
    assert.equal(read(t.bob, 'config.json'), 'MINE\n');
  });

  test('but .DS_Store never blocks a pull or a way back to main', async () => {
    await shared({ '.DS_Store': 'team 1\n', 'a/.DS_Store': 'team 1\n' });
    ignore('.DS_Store');
    await git(t.bob, ['checkout', '-q', '-b', 'task/ds']);
    await git(t.bob, ['rm', '-q', '--cached', '.DS_Store', 'a/.DS_Store']);
    await git(t.bob, ['commit', '-q', '-m', 'stop tracking']);
    write(t.bob, '.DS_Store', 'mac\n');
    write(t.bob, 'a/.DS_Store', 'mac\n');
    assert.deepEqual(await switchToBase(t.bob, (await taskBase(t.bob))!), { kind: 'ok', branch: 'main' });
    write(t.bob, 'b/.DS_Store', 'mac\n');
    await teamPushes({ 'b/.DS_Store': 'team\n' });
    assert.equal((await pull(t.bob)).kind, 'ok');
  });

  test('a .DS_Store that is not ignored does not block either, tracked or not', async () => {
    await shared({ '.DS_Store': 'team 1\n' });
    write(t.bob, '.DS_Store', 'finder\n');
    write(t.bob, 'b/.DS_Store', 'finder\n');
    await teamPushes({ '.DS_Store': 'team 2\n', 'b/.DS_Store': 'team\n' });
    await git(t.bob, ['checkout', '-q', '-b', 'old']);
    assert.deepEqual(await startTask(t.bob, 'task/a', (await taskBase(t.bob))!), { kind: 'ok', branch: 'task/a' });
    await teamPushes({ 'c/.DS_Store': 'team\n' });
    await git(t.bob, ['checkout', '-q', 'main']);
    write(t.bob, 'c/.DS_Store', 'finder\n');
    assert.equal((await pull(t.bob)).kind, 'ok');
  });

  test('a folder with only a .DS_Store makes way for a file of the team', async () => {
    write(t.bob, 'utils/.DS_Store', 'finder\n');
    write(t.bob, 'tools/.DS_Store', 'finder\n');
    await teamPushes({ utils: 'team\n' });
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal(read(t.bob, 'utils'), 'team\n');
    await teamPushes({ tools: 'team\n' });
    assert.deepEqual(await startTask(t.bob, 'task/a', (await taskBase(t.bob))!), { kind: 'ok', branch: 'task/a' });
    write(t.bob, 'docs/mine', 'MINE\n');
    await teamPushes({ docs: 'team\n' });
    assert.deepEqual(await startTask(t.bob, 'task/b', (await taskBase(t.bob))!), { kind: 'localChanges', files: ['docs'] });
  });

  test('a staged .DS_Store makes way too, and stays untracked if I stopped tracking it', async () => {
    await shared({ '.DS_Store': 'team 1\n' });
    write(t.bob, 'new/.DS_Store', 'finder\n');
    await git(t.bob, ['add', 'new/.DS_Store']);
    await git(t.bob, ['rm', '-q', '--cached', '.DS_Store']);
    await teamPushes({ '.DS_Store': 'team 2\n', 'new/.DS_Store': 'team\n' });
    assert.deepEqual(await startTask(t.bob, 'task/a', (await taskBase(t.bob))!), { kind: 'ok', branch: 'task/a' });
    assert.equal((await git(t.bob, ['ls-files', '--', '.DS_Store'])).trim(), '');
  });

  test('a file of mine where the folder of a .DS_Store was stays', async () => {
    await shared({ 'notes/.DS_Store': 'team 1\n' });
    await git(t.bob, ['checkout', '-q', '-b', 'task/n']);
    rmSync(join(t.bob, 'notes'), { recursive: true });
    write(t.bob, 'notes', 'MINE\n');
    await teamPushes({ 'notes/.DS_Store': 'team 2\n' });
    const base = (await taskBase(t.bob))!;
    assert.deepEqual(await startTask(t.bob, 'task/a', base), { kind: 'localChanges', files: ['notes'] });
    await git(t.bob, ['branch', '-f', 'main', 'origin/main']);
    assert.deepEqual(await switchToBase(t.bob, base), { kind: 'localChanges', files: ['notes'] });
    assert.equal(read(t.bob, 'notes'), 'MINE\n');
  });

  test('staged work in a folder that is a file on main stays, with or without a .DS_Store', async () => {
    await shared({ utils: 'u\n' });
    await git(t.bob, ['checkout', '-q', '-b', 'task/u']);
    await git(t.bob, ['rm', '-q', 'utils']);
    write(t.bob, 'utils/index.js', 'i\n');
    await commitAll(t.bob, 'folder');
    const base = (await taskBase(t.bob))!;
    write(t.bob, 'utils/b.js', 'MINE\n');
    await git(t.bob, ['add', 'utils/b.js']);
    const refused = { kind: 'localChanges', files: ['utils'] };
    assert.deepEqual(await switchToBase(t.bob, base), refused);
    write(t.bob, 'utils/.DS_Store', 'finder\n');
    assert.deepEqual(await switchToBase(t.bob, base), refused);
    assert.deepEqual(await startTask(t.bob, 'task/a', base), refused);
    assert.equal(read(t.bob, 'utils/b.js'), 'MINE\n');
    await commitAll(t.bob, 'b');
    assert.deepEqual(await switchToBase(t.bob, base), { kind: 'ok', branch: 'main' });
  });

  test('staged work in a folder that was a file only on my branch stays', async () => {
    await git(t.bob, ['checkout', '-q', '-b', 'task/f']);
    write(t.bob, 'utils', 'u\n');
    await commitAll(t.bob, 'file');
    rmSync(join(t.bob, 'utils'));
    write(t.bob, 'utils/b.js', 'MINE\n');
    await git(t.bob, ['add', '-A']);
    const base = (await taskBase(t.bob))!;
    assert.deepEqual(await switchToBase(t.bob, base), { kind: 'localChanges', files: ['utils'] });
    assert.equal(read(t.bob, 'utils/b.js'), 'MINE\n');
  });

  test('a staged file that took the place of a folder stays', async () => {
    await shared({ 'lib/a': 'a\n' });
    await git(t.bob, ['checkout', '-q', '-b', 'task/l']);
    write(t.bob, 'lib/b', 'b\n');
    await commitAll(t.bob, 'b');
    rmSync(join(t.bob, 'lib'), { recursive: true });
    write(t.bob, 'lib', 'MINE\n');
    await git(t.bob, ['add', '-A']);
    const base = (await taskBase(t.bob))!;
    assert.deepEqual(await switchToBase(t.bob, base), { kind: 'localChanges', files: ['lib'] });
    assert.equal(read(t.bob, 'lib'), 'MINE\n');
  });

  test('a pull stops for a folder that took the place of a staged file, and leaves no stash behind', async () => {
    await shared({ 'lib/a': 'a\n' });
    write(t.alice, 'other.txt', 'team\n');
    await commitAll(t.alice, 'team');
    await git(t.alice, ['push', '-q']);
    rmSync(join(t.bob, 'lib'), { recursive: true });
    write(t.bob, 'lib', 'STAGED\n');
    await git(t.bob, ['add', '-A']);
    rmSync(join(t.bob, 'lib'));
    write(t.bob, 'lib/b', 'MINE\n');
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['lib'] });
    assert.equal(read(t.bob, 'lib/b'), 'MINE\n');
    assert.ok(!existsSync(join(t.bob, '.git/MERGE_AUTOSTASH')));

    rmSync(join(t.bob, 'lib/b'));
    write(t.bob, 'lib/.DS_Store', 'finder\n');
    assert.equal((await pull(t.bob)).kind, 'ok', 'only a .DS_Store in it: nothing to lose');
  });

  test('a pull stops when a staged file and the folder of another differ only in upper and lower case', async (c) => {
    if (!ignoresCase()) return c.skip('only where a.txt and A.txt are the same file');
    await teamPushes();
    write(t.bob, 'lib/x', 'STAGED\n');
    await git(t.bob, ['add', 'lib/x']);
    rmSync(join(t.bob, 'lib'), { recursive: true });
    write(t.bob, 'LIB', 'MINE\n');
    await git(t.bob, ['add', 'LIB']);
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['LIB'] });
    assert.equal(read(t.bob, 'LIB'), 'MINE\n');
  });

  test('the same with the folder on disk', async (c) => {
    if (!ignoresCase()) return c.skip('only where a.txt and A.txt are the same file');
    await teamPushes();
    write(t.bob, 'LIB', 'STAGED\n');
    await git(t.bob, ['add', 'LIB']);
    rmSync(join(t.bob, 'LIB'));
    write(t.bob, 'lib/x', 'MINE\n');
    await git(t.bob, ['add', 'lib/x']);
    await pull(t.bob);
    assert.ok(existsSync(join(t.bob, 'lib/x')), 'still there');
    assert.equal(read(t.bob, 'lib/x'), 'MINE\n');
  });

  test('a file I turned into a folder comes along to a new task', async () => {
    await shared({ utils: 'u\n' });
    rmSync(join(t.bob, 'utils'));
    write(t.bob, 'utils/b.js', 'MINE\n');
    await git(t.bob, ['add', '-A']);
    assert.deepEqual(await startTask(t.bob, 'task/a', (await taskBase(t.bob))!), { kind: 'ok', branch: 'task/a' });
    assert.equal(read(t.bob, 'utils/b.js'), 'MINE\n');
  });

  test('a staged file stays when main has one that differs only in upper and lower case', async (c) => {
    if (!ignoresCase()) return c.skip('case-sensitive disk');
    write(t.bob, 'a/x.txt', 'MINE\n');
    await git(t.bob, ['add', 'a/x.txt']);
    await teamPushes({ 'A/x.txt': 'team\n' });
    assert.deepEqual(await startTask(t.bob, 'task/a', (await taskBase(t.bob))!), { kind: 'localChanges', files: ['a/x.txt'] });
    assert.equal(read(t.bob, 'a/x.txt'), 'MINE\n');
  });

  test('untracked files git would have to remove are named', async () => {
    await shared({ 'a/b': 'b\n' });
    await git(t.bob, ['checkout', '-q', '-b', 'task/r']);
    write(t.bob, 'a/x', 'x\n');
    await commitAll(t.bob, 'x');
    await git(t.bob, ['rm', '-rq', '--cached', 'a']);
    assert.deepEqual(await switchToBase(t.bob, (await taskBase(t.bob))!), { kind: 'localChanges', files: ['a/x'] });
    assert.equal(read(t.bob, 'a/x'), 'x\n');
  });

  test('a .DS_Store in a staged folder that was a file does not make the pull fail', async () => {
    await shared({ utils: 'u\n' });
    rmSync(join(t.bob, 'utils'));
    write(t.bob, 'utils/index.js', 'MINE\n');
    await git(t.bob, ['add', '-A']);
    write(t.bob, 'utils/.DS_Store', 'finder\n');
    await teamPushes();
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal(read(t.bob, 'utils/index.js'), 'MINE\n');
  });

  test('are found when only the case of an accented letter differs', async (c) => {
    if (!ignoresCase()) return c.skip('case-sensitive disk');
    ignore('*.cfg');
    write(t.bob, 'É.cfg', 'MINE\n');
    write(t.bob, 'Ünter/ä.cfg', 'MINE\n');
    await teamPushes({ 'é.cfg': 'team\n', 'ünter/Ä.cfg': 'team\n', 'ไทย.cfg': 'team\n' });
    const r = await pull(t.bob);
    assert.deepEqual(r.kind === 'untrackedInTheWay' && r.files.map((f) => f.normalize('NFC')), ['é.cfg', 'ünter/Ä.cfg']);
    assert.equal(read(t.bob, 'É.cfg'), 'MINE\n');
  });

  test('work next to a .DS_Store in the way is still protected', async () => {
    await shared({ '.DS_Store': 'team\n', tool: 'x\n' });
    ignore('.DS_Store', '*.cfg');
    await git(t.bob, ['checkout', '-q', '-b', 'task/t']);
    await git(t.bob, ['rm', '-q', '--cached', '.DS_Store']);
    await git(t.bob, ['rm', '-q', 'tool']);
    write(t.bob, 'tool/a', 'a\n');
    await git(t.bob, ['add', 'tool/a']);
    await git(t.bob, ['commit', '-q', '-m', 'folder']);
    write(t.bob, 'tool/my.cfg', 'MINE\n');
    write(t.bob, '.DS_Store', 'finder\n');
    assert.notEqual((await switchToBase(t.bob, (await taskBase(t.bob))!)).kind, 'ok');
    assert.equal(read(t.bob, 'tool/my.cfg'), 'MINE\n');
  });

  test('a folder with only a .DS_Store where a file was is empty', async () => {
    await shared({ utils: 'u\n' });
    rmSync(join(t.bob, 'utils'));
    write(t.bob, 'utils/.DS_Store', 'finder\n');
    await teamPushes();
    assert.equal((await pull(t.bob)).kind, 'ok');
  });

  test('are found when only upper and lower case differ', async (c) => {
    if (!ignoresCase()) return c.skip('case-sensitive disk');
    ignore('Config.json');
    write(t.bob, 'Config.json', 'MINE\n');
    await teamPushes({ 'config.json': 'team\n' });
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['config.json'] });
    assert.equal(read(t.bob, 'Config.json'), 'MINE\n');
  });

  test('are found when the project has a file called head', async () => {
    write(t.bob, 'head', 'x\n');
    await commitAll(t.bob, 'head');
    ignore('config.json');
    write(t.bob, 'config.json', 'MINE\n');
    await teamPushes({ 'config.json': 'team\n' });
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['config.json'] });
  });

  test('with the same content are fine, next to names git cannot read from a list', { skip: process.platform === 'win32' }, async () => {
    ignore('config.json', '"q', 'lnk');
    for (const repo of [t.alice, t.bob]) {
      write(repo, 'config.json', 'same\n');
      write(repo, '"q', 'same\n');
      symlinkSync('nowhere', join(repo, 'lnk'));
    }
    await commitAndPush(t.alice, 'same');
    const r = await pull(t.bob);
    assert.equal(r.kind === 'untrackedInTheWay' && r.files.includes('config.json'), false, JSON.stringify(r));
  });
});
