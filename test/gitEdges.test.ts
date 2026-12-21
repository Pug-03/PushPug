// Less common git situations where a wrong answer loses work, commits the wrong
// version, or sends commits to the wrong branch. All against real repositories.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, read, editLine, commitAll, commitAndPush, type Team } from './helpers';
import { git, runGit } from '../src/git/exec';
import { checkRepo, currentBranch, dropAutostashIfResolved, finishMerge, mergeRef, pull, workingTreeFiles } from '../src/git/repo';
import { chooseSide, getConflictState, topStash, unmergedFiles, untrackDsStore } from '../src/git/conflicts';
import { captureBeforePull, finishUndoRecord, safePush, undoMerge, type UndoRecord } from '../src/git/safety';
import { pushBranch, startTask, taskBase, trackRemoteBranch } from '../src/git/branches';

const BIN = (n: number) => Buffer.from([0, n, n, n]);
const bytes = (repo: string, f: string) => readFileSync(join(repo, f));
const posix = process.platform === 'win32' ? { skip: 'needs a POSIX shell hook / file modes' } : {};

let t: Team;
beforeEach(async () => {
  t = await makeTeam();
});
afterEach(() => t.cleanup());

/** Alice pushes `files`; bob pulls them. */
async function shared(files: Record<string, string | Buffer>) {
  for (const [f, v] of Object.entries(files)) write(t.alice, f, v);
  await commitAndPush(t.alice, 'shared');
  await git(t.bob, ['pull', '-q']);
}
async function pullWithUndo(): Promise<UndoRecord> {
  const before = await captureBeforePull(t.bob);
  assert.equal((await pull(t.bob)).kind, 'ok');
  return (await finishUndoRecord(t.bob, before!))!;
}
function hook(name: string, script: string) {
  const file = join(t.bob, '.git/hooks', name);
  write(t.bob, `.git/hooks/${name}`, `#!/bin/sh\n${script}\n`);
  chmodSync(file, 0o755);
}

describe('pushing never lands on the main branch by accident', () => {
  beforeEach(async () => {
    // git's default: a branch made from origin/main tracks origin/main.
    await git(t.bob, ['checkout', '-q', '-b', 'feature', 'origin/main']);
    write(t.bob, 'wip.txt', 'x\n');
    await commitAll(t.bob, 'unreviewed');
  });
  const mainLog = () => git(t.remote, ['log', '--format=%s', 'main']);

  test('Push on a branch that tracks origin/main is stopped', async () => {
    assert.deepEqual(await safePush(t.bob), { kind: 'otherBranch', branch: 'feature', upstream: 'main' });
    assert.doesNotMatch(await mainLog(), /unreviewed/);
  });

  test('a rejected first push connects the branch to its own name, not main', async () => {
    await git(t.alice, ['checkout', '-q', '-b', 'feature']);
    write(t.alice, 'alice.txt', 'a\n');
    await commitAll(t.alice, 'alice');
    await git(t.alice, ['push', '-q', '-u', 'origin', 'feature']);
    assert.equal((await pushBranch(t.bob, 'origin', 'feature')).kind, 'rejected');
    assert.equal(await trackRemoteBranch(t.bob, 'origin', 'feature'), true);
    assert.equal((await checkRepo(t.bob)).upstream, 'origin/feature');
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal((await safePush(t.bob)).kind, 'ok');
    assert.doesNotMatch(await mainLog(), /unreviewed/);
  });

  test('a single-branch clone can follow another branch too', async () => {
    const solo = join(t.dir, 'solo');
    await git(t.alice, ['push', '-q', 'origin', 'main:feature']);
    await git(t.dir, ['clone', '-q', '--single-branch', '-b', 'main', t.remote, solo]);
    await git(solo, ['checkout', '-q', '--no-track', '-b', 'feature']);
    assert.equal(await trackRemoteBranch(solo, 'origin', 'feature'), true);
    assert.equal((await checkRepo(solo)).upstream, 'origin/feature');
  });
});

describe('whose version is whose', () => {
  test('a leftover autostash does not make a squash conflict look like an autostash one, and is kept', async () => {
    await shared({ 'x.bin': BIN(1) });
    write(t.alice, 'x.bin', BIN(2));
    await commitAndPush(t.alice, 'team');
    write(t.bob, 'x.bin', BIN(3));
    assert.equal((await pull(t.bob)).kind, 'autostashConflict');
    await chooseSide(t.bob, 'x.bin', 'team'); // keeps the stash
    const kept = (await topStash(t.bob))!.sha;
    await git(t.bob, ['checkout', '-q', '-b', 'side']);
    write(t.bob, 'x.bin', BIN(4));
    await commitAll(t.bob, 'mine');
    write(t.alice, 'x.bin', BIN(5));
    await commitAndPush(t.alice, 'team 2');
    await git(t.bob, ['fetch', '-q']);
    await runGit(t.bob, ['merge', '--squash', 'origin/main']);
    assert.equal((await getConflictState(t.bob))?.kind, 'other');
    assert.deepEqual(await chooseSide(t.bob, 'x.bin', 'mine'), { kind: 'unclear' });
    assert.deepEqual(await chooseSide(t.bob, 'x.bin', 'current'), { kind: 'ok' });
    assert.deepEqual(bytes(t.bob, 'x.bin'), BIN(4));
    assert.equal((await topStash(t.bob))?.sha, kept);
  });

  test('autostash is still recognised when the team renamed the file, or mine is a deletion', async () => {
    await shared({ 'old.txt': 'a\nb\nc\nd\ne\nf\n', 'gone.txt': '1\n2\n3\n' });
    await git(t.alice, ['mv', 'old.txt', 'new.txt']);
    editLine(t.alice, 'new.txt', 3, 'team');
    await commitAndPush(t.alice, 'rename');
    editLine(t.bob, 'old.txt', 3, 'mine');
    assert.equal((await pull(t.bob)).kind, 'autostashConflict');

    await git(t.bob, ['reset', '-q', '--hard']);
    await git(t.bob, ['stash', 'clear']);
    editLine(t.alice, 'gone.txt', 2, 'team');
    await commitAndPush(t.alice, 'edit');
    rmSync(join(t.bob, 'gone.txt'));
    assert.equal((await pull(t.bob)).kind, 'autostashConflict');
  });

  test('a rebase stopped at a merge commit: mine / team is not offered', async () => {
    await shared({ 'logo.bin': BIN(1) });
    await git(t.alice, ['checkout', '-q', '-b', 'feat']);
    write(t.alice, 'logo.bin', BIN(2));
    await commitAll(t.alice, 'feat');
    await git(t.alice, ['push', '-q', 'origin', 'feat']);
    await git(t.alice, ['checkout', '-q', 'main']);
    write(t.alice, 'other.txt', 'x\n');
    await commitAndPush(t.alice, 'move main');
    write(t.bob, 'logo.bin', BIN(3));
    await commitAll(t.bob, 'mine');
    await git(t.bob, ['fetch', '-q']);
    await runGit(t.bob, ['merge', 'origin/feat']);
    write(t.bob, 'logo.bin', BIN(4));
    await commitAll(t.bob, 'merged');
    await runGit(t.bob, ['pull', '--rebase=merges']);
    assert.deepEqual(await unmergedFiles(t.bob), ['logo.bin']);
    assert.equal((await getConflictState(t.bob))?.kind, 'other');
    assert.deepEqual(await chooseSide(t.bob, 'logo.bin', 'mine'), { kind: 'unclear' });
  });

  test('both renamed and edited the same file: a version full of conflict markers cannot be picked', async () => {
    await shared({ 'f.txt': 'a\nb\nc\nd\ne\nf\ng\nh\n' });
    for (const [repo, name] of [[t.alice, 'team.txt'], [t.bob, 'mine.txt']] as const) {
      await git(repo, ['mv', 'f.txt', name]);
      editLine(repo, name, 4, name);
      await commitAll(repo, name);
    }
    await git(t.alice, ['push', '-q']);
    assert.equal((await pull(t.bob)).kind, 'mergeConflict');
    const c = (await getConflictState(t.bob))!;
    assert.deepEqual(c.pick, [{ file: 'f.txt', reason: 'deleted', choices: [{ side: 'mine', deletes: true }] }]);
    assert.equal((await chooseSide(t.bob, 'mine.txt', 'mine')).kind, 'unclear');
    assert.ok((await unmergedFiles(t.bob)).includes('mine.txt'));
    assert.deepEqual(await chooseSide(t.bob, 'mine.txt', 'team'), { kind: 'ok' }, 'deleting it is still possible');
  });

  test('a rebase with every file settled is "waiting", not just a detached HEAD', async () => {
    await shared({ 'logo.bin': BIN(1) });
    write(t.alice, 'logo.bin', BIN(2));
    await commitAndPush(t.alice, 'team');
    write(t.bob, 'logo.bin', BIN(3));
    await commitAll(t.bob, 'mine');
    await runGit(t.bob, ['pull', '--rebase']);
    await chooseSide(t.bob, 'logo.bin', 'mine');
    const waiting = await checkRepo(t.bob);
    assert.deepEqual([waiting.state, waiting.rebasing], ['detached', true]);
    await git(t.bob, ['-c', 'core.editor=true', 'rebase', '--continue']);
    await git(t.bob, ['checkout', '-q', '--detach']);
    assert.equal((await checkRepo(t.bob)).rebasing, false);
  });

  test('picking a version works outside a sparse checkout', async () => {
    await shared({ 'in/a.txt': 'a\n', 'out/x.bin': BIN(1) });
    write(t.alice, 'out/x.bin', BIN(2));
    await commitAndPush(t.alice, 'team');
    write(t.bob, 'out/x.bin', BIN(3));
    await commitAll(t.bob, 'mine');
    await git(t.bob, ['sparse-checkout', 'set', 'in']);
    await pull(t.bob);
    assert.deepEqual(await chooseSide(t.bob, 'out/x.bin', 'mine'), { kind: 'ok' });
    assert.deepEqual(await unmergedFiles(t.bob), []);
  });

  test('the executable bit comes along when git ignores file modes', posix, async () => {
    await shared({ 'run.bin': BIN(1) });
    write(t.alice, 'run.bin', BIN(2));
    chmodSync(join(t.alice, 'run.bin'), 0o755);
    await commitAndPush(t.alice, 'team');
    await git(t.bob, ['config', 'core.fileMode', 'false']);
    write(t.bob, 'run.bin', BIN(3));
    await commitAll(t.bob, 'mine');
    await pull(t.bob);
    await chooseSide(t.bob, 'run.bin', 'team');
    assert.match(await git(t.bob, ['ls-files', '-s', 'run.bin']), /^100755/);
  });
});

describe('the autostash backup', () => {
  test('is kept after a hard reset, even when one of its files is edited again', async () => {
    await shared({ 'other.txt': 'o\n' });
    editLine(t.alice, 'app.txt', 2, 'team');
    await commitAndPush(t.alice, 'team');
    editLine(t.bob, 'app.txt', 2, 'mine');
    write(t.bob, 'other.txt', 'hours of work\n');
    const r = await pull(t.bob);
    assert.equal(r.kind, 'autostashConflict');
    await git(t.bob, ['reset', '-q', '--hard']);
    editLine(t.bob, 'app.txt', 5, 'small edit');
    assert.equal(await dropAutostashIfResolved(t.bob), false);
    assert.ok(await topStash(t.bob));
  });

  test('is dropped when a file it holds is already the same in the team version', async () => {
    await shared({ 'other.txt': 'o\n' });
    editLine(t.alice, 'app.txt', 2, 'team');
    write(t.alice, 'other.txt', 'same\n');
    await commitAndPush(t.alice, 'team');
    editLine(t.bob, 'app.txt', 2, 'mine');
    write(t.bob, 'other.txt', 'same\n');
    assert.equal((await pull(t.bob)).kind, 'autostashConflict');
    editLine(t.bob, 'app.txt', 1, 'resolved');
    await git(t.bob, ['add', 'app.txt']);
    assert.equal(await dropAutostashIfResolved(t.bob), true);
  });
});

describe('undo only when nothing can be lost', () => {
  test('refused when the working copy cannot be read completely (intent-to-add)', async () => {
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    const rec = await pullWithUndo();
    write(t.bob, 'app.txt', 'my edit\n');
    write(t.bob, 'new.txt', 'my new file\n');
    await git(t.bob, ['add', '-N', 'new.txt']);
    assert.equal((await undoMerge(rec)).kind, 'changed');
    assert.equal(read(t.bob, 'app.txt'), 'my edit\n');
    assert.equal(read(t.bob, 'new.txt'), 'my new file\n');
  });

  test('refused when it would overwrite an ignored file made since', async () => {
    await shared({ 'config.json': 'default\n' });
    await git(t.alice, ['rm', '-q', 'config.json']);
    write(t.alice, '.gitignore', 'config.json\n');
    await commitAndPush(t.alice, 'stop tracking');
    const rec = await pullWithUndo();
    write(t.bob, 'config.json', 'MY SETTINGS\n');
    assert.equal((await undoMerge(rec)).kind, 'changed');
    assert.equal(read(t.bob, 'config.json'), 'MY SETTINGS\n');
  });

  test('refused on another branch, and still possible back on the first one', async () => {
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    const rec = await pullWithUndo();
    await git(t.bob, ['checkout', '-q', '-b', 'task/x']);
    assert.deepEqual(await undoMerge(rec), { kind: 'otherBranch', branch: 'main' });
    await git(t.bob, ['checkout', '-q', 'main']);
    assert.equal((await undoMerge(rec)).kind, 'ok');
  });
});

describe('pulling over files git does not track', () => {
  test('an ignored file a teammate starts tracking is not overwritten', async () => {
    write(t.bob, '.git/info/exclude', 'config.json\n');
    write(t.bob, 'config.json', 'MY SETTINGS\n');
    write(t.alice, 'config.json', 'team\n');
    await commitAndPush(t.alice, 'add config');
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['config.json'] });
    assert.equal(read(t.bob, 'config.json'), 'MY SETTINGS\n');
    write(t.bob, 'config.json', 'team\n');
    assert.equal((await pull(t.bob)).kind, 'ok', 'the same content is no problem');
  });

  test('a file where a teammate added a folder, and the other way round', async () => {
    write(t.bob, '.git/info/exclude', 'data\n');
    write(t.bob, 'data', 'MINE\n');
    write(t.bob, 'docs/mine.txt', 'MINE\n');
    write(t.alice, 'data/a.txt', 'team\n');
    write(t.alice, 'docs', 'team\n');
    await commitAndPush(t.alice, 'add');
    assert.deepEqual(await pull(t.bob), { kind: 'untrackedInTheWay', files: ['data', 'docs'] });
    assert.equal(read(t.bob, 'data'), 'MINE\n');
  });

  test('"stop tracking .DS_Store" survives the next pull', async () => {
    await shared({ '.DS_Store': BIN(1) });
    write(t.alice, '.DS_Store', BIN(2));
    await commitAndPush(t.alice, 'team');
    write(t.bob, '.DS_Store', BIN(3));
    await pull(t.bob);
    assert.equal((await untrackDsStore(t.bob)).kind, 'ok');
    assert.equal((await git(t.bob, ['ls-files', '.DS_Store'])).trim(), '');
    write(t.alice, 'n.txt', 'n\n');
    await commitAndPush(t.alice, 'n');
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.equal((await git(t.bob, ['ls-files', '.DS_Store'])).trim(), '');
    assert.ok(existsSync(join(t.bob, '.DS_Store')));
  });
});

describe('hooks', posix, () => {
  test('a hook that refuses the merge commit is reported with its own words', async () => {
    write(t.alice, 'a.txt', 'a\n');
    await commitAndPush(t.alice, 'a');
    write(t.bob, 'b.txt', 'b\n');
    await commitAll(t.bob, 'b');
    hook('commit-msg', 'echo "TICKET NUMBER MISSING" >&2; exit 1');
    for (const r of [await pull(t.bob), await finishMerge(t.bob)]) {
      assert.equal(r.kind, 'error');
      assert.match(r.kind === 'error' ? r.message : '', /TICKET NUMBER MISSING/);
    }
  });

  test('a slow local command is not called a network problem', async () => {
    hook('post-checkout', 'sleep 3');
    const r = await startTask(t.bob, 'task/slow', (await taskBase(t.bob))!, { timeoutMs: 1000 });
    assert.equal(r.kind === 'error' && r.code, 'other');
  });
});

describe('names and settings that confuse git', () => {
  test('the remote renamed master to main', async () => {
    await git(t.remote, ['branch', 'master', 'main']);
    await git(t.bob, ['fetch', '-q']);
    await git(t.bob, ['remote', 'set-head', 'origin', 'master']);
    await git(t.remote, ['branch', '-D', 'master']);
    await git(t.bob, ['fetch', '-q', '--prune']);
    assert.equal((await taskBase(t.bob))?.base, 'main');
  });

  test('a tag named like the branch, and a local branch named like origin/main', async () => {
    await git(t.bob, ['checkout', '-q', '-b', 'v1']);
    await git(t.bob, ['tag', 'v1']);
    assert.equal(await currentBranch(t.bob), 'v1');
    assert.equal((await pushBranch(t.bob, 'origin', 'v1')).kind, 'ok');
    await git(t.bob, ['checkout', '-q', 'main']);
    await git(t.bob, ['branch', 'origin/main']);
    assert.equal((await checkRepo(t.bob)).upstream, 'origin/main');
    assert.equal((await startTask(t.bob, 'task/x', (await taskBase(t.bob))!)).kind, 'ok');
  });

  test('mergeOptions = --ff-only on the branch', async () => {
    write(t.alice, 'a.txt', 'a\n');
    await commitAndPush(t.alice, 'a');
    write(t.bob, 'b.txt', 'b\n');
    await commitAll(t.bob, 'b');
    await git(t.bob, ['config', 'branch.main.mergeOptions', '--ff-only']);
    assert.equal((await pull(t.bob)).kind, 'ok');
    write(t.alice, 'c.txt', 'c\n');
    await commitAndPush(t.alice, 'c');
    await git(t.bob, ['fetch', '-q']);
    assert.equal((await mergeRef(t.bob, 'refs/remotes/origin/main')).kind, 'ok');
  });

  test('pull.ff = false still makes a merge commit', async () => {
    write(t.alice, 'a.txt', 'a\n');
    await commitAndPush(t.alice, 'a');
    await git(t.bob, ['config', 'pull.ff', 'false']);
    assert.equal((await pull(t.bob)).kind, 'ok');
    assert.ok((await runGit(t.bob, ['rev-parse', '-q', '--verify', 'HEAD^2'])).code === 0);
  });

  test('a rename noticed in the working copy (add -N)', async () => {
    await git(t.bob, ['config', 'status.renames', 'true']);
    await git(t.bob, ['mv', 'app.txt', 'moved.txt']);
    await git(t.bob, ['reset', '-q']);
    await git(t.bob, ['add', '-N', 'moved.txt']);
    assert.deepEqual(await workingTreeFiles(t.bob), ['moved.txt']);
  });

  test('log.showSignature does not leak into commit ids', posix, async () => {
    const gpg = join(t.dir, 'gpg');
    write(t.dir, 'gpg', '#!/bin/sh\ncat >/dev/null\necho "gpg: cannot check" >&2\necho "[GNUPG:] SIG_CREATED " >&2\nprintf -- "-----BEGIN PGP SIGNATURE-----\\nx\\n-----END PGP SIGNATURE-----\\n"\n');
    chmodSync(gpg, 0o755);
    await git(t.alice, ['config', 'gpg.program', gpg]);
    await git(t.bob, ['config', 'gpg.program', gpg]);
    await git(t.bob, ['config', 'log.showSignature', 'true']);
    write(t.alice, 'a.txt', 'a\n');
    await git(t.alice, ['add', '-A']);
    await git(t.alice, ['commit', '-q', '-S', '-m', 'signed']);
    await git(t.alice, ['push', '-q']);
    const snap = await checkRepo(t.bob, { fetch: true });
    assert.deepEqual(snap.incoming.map((c) => c.sha), [snap.upstreamSha]);
  });

  test("git's own repository variables from the editor's environment are ignored", async () => {
    process.env.GIT_DIR = join(t.alice, '.git');
    process.env.GIT_INDEX_FILE = join(t.alice, '.git/index');
    try {
      await runGit(t.bob, ['checkout', '-q', '-b', 'bobs']);
      assert.equal(await currentBranch(t.bob), 'bobs');
    } finally {
      delete process.env.GIT_DIR;
      delete process.env.GIT_INDEX_FILE;
    }
    assert.equal(await currentBranch(t.alice), 'main');
  });
});
