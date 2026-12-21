// Conflicts that can't be fixed as text, against real repositories. The risky
// part is which side is whose: merge and autostash/rebase are mirrored.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTeam, write, read, commitAll, commitAndPush, type Team } from './helpers';
import { git, runGit } from '../src/git/exec';
import { checkRepo, dropAutostashIfResolved, finishMerge, pull } from '../src/git/repo';
import { chooseSide, getConflictState, topStash, untrackDsStore, unmergedFiles } from '../src/git/conflicts';

const BASE = Buffer.from([0, 1, 2, 3]);
const MINE = Buffer.from([0, 5, 5, 5]);
const TEAM = Buffer.from([0, 9, 9, 9]);
const bytes = (repo: string, f: string) => readFileSync(join(repo, f));

describe('conflicts in files that are not text', () => {
  let t: Team;
  beforeEach(async () => {
    t = await makeTeam();
  });
  afterEach(() => t.cleanup());

  /** Both have `files`; alice pushes `team`, bob has `mine` (committed or not). null = deleted. */
  async function diverge(files: string[], mine: Buffer | string | null, team: Buffer | string | null, committed: boolean, base: Buffer | string = BASE) {
    for (const f of files) write(t.alice, f, base);
    await commitAndPush(t.alice, 'base');
    await git(t.bob, ['pull', '-q']);
    const put = async (repo: string, v: Buffer | string | null) => {
      for (const f of files) v === null ? await git(repo, ['rm', '-q', '--', `:(literal)${f}`]) : write(repo, f, v);
    };
    await put(t.alice, team);
    await commitAndPush(t.alice, 'team');
    await put(t.bob, mine);
    if (committed) await commitAll(t.bob, 'mine');
  }

  for (const [kind, committed] of [['merge', true], ['autostash', false]] as const) {
    for (const [side, want] of [['mine', MINE], ['team', TEAM]] as const) {
      test(`${kind}: "${side}" keeps that version and settles the file`, async () => {
        await diverge(['logo.png'], MINE, TEAM, committed);
        await pull(t.bob);
        const c = await getConflictState(t.bob);
        assert.equal(c?.kind, kind);
        assert.deepEqual(c?.pick, [{ file: 'logo.png', reason: 'binary', choices: [{ side: 'mine', deletes: false }, { side: 'team', deletes: false }] }]);
        assert.deepEqual(await chooseSide(t.bob, 'logo.png', side), { kind: 'ok' });
        assert.deepEqual(bytes(t.bob, 'logo.png'), want);
        assert.deepEqual(await unmergedFiles(t.bob), []);
      });
    }
  }

  test('merge: the merge can be finished afterwards', async () => {
    await diverge(['logo.png'], MINE, TEAM, true);
    await pull(t.bob);
    await chooseSide(t.bob, 'logo.png', 'mine');
    assert.equal((await finishMerge(t.bob)).kind, 'ok');
    assert.deepEqual(bytes(t.bob, 'logo.png'), MINE);
  });

  test('autostash: the backup stays until the last file is settled', async () => {
    await diverge(['a.bin', 'b.bin'], MINE, TEAM, false);
    const r = await pull(t.bob);
    assert.equal(r.kind, 'autostashConflict');
    if (r.kind !== 'autostashConflict') return;
    await chooseSide(t.bob, 'a.bin', 'mine');
    assert.equal(await dropAutostashIfResolved(t.bob, r.stashSha), false);
    assert.equal((await topStash(t.bob))?.sha, r.stashSha);
    await chooseSide(t.bob, 'b.bin', 'mine');
    assert.equal(await dropAutostashIfResolved(t.bob, r.stashSha), true);
  });

  test('rebase: sides are mirrored like autostash', async () => {
    for (const [side, want] of [['mine', MINE], ['team', TEAM]] as const) {
      const name = `${side}.bin`;
      await diverge([name], MINE, TEAM, true);
      await runGit(t.bob, ['pull', '--rebase']);
      assert.equal((await checkRepo(t.bob)).conflict?.kind, 'rebase');
      assert.deepEqual(await chooseSide(t.bob, name, side), { kind: 'ok' });
      assert.deepEqual(bytes(t.bob, name), want);
      await git(t.bob, ['rebase', '--abort']);
      await git(t.bob, ['reset', '-q', '--hard', 'origin/main']);
    }
  });

  test('cherry-pick: "mine" and "team" are unknowable, only current / incoming work', async () => {
    await diverge(['logo.png'], MINE, TEAM, true);
    await git(t.bob, ['fetch', '-q']);
    await runGit(t.bob, ['cherry-pick', 'origin/main']);
    const c = await getConflictState(t.bob);
    assert.equal(c?.kind, 'other');
    assert.deepEqual(c?.pick[0].choices.map((x) => x.side), ['current', 'incoming']);
    assert.equal((await chooseSide(t.bob, 'logo.png', 'mine')).kind, 'unclear');
    assert.deepEqual(await unmergedFiles(t.bob), ['logo.png']);
    assert.equal((await chooseSide(t.bob, 'logo.png', 'incoming')).kind, 'ok');
    assert.deepEqual(bytes(t.bob, 'logo.png'), TEAM);
  });

  test('text and binary mixed: only the binary file needs picking', async () => {
    write(t.alice, 'logo.png', BASE);
    await commitAndPush(t.alice, 'base');
    await git(t.bob, ['pull', '-q']);
    write(t.alice, 'logo.png', TEAM);
    write(t.alice, 'readme.md', '# team\n');
    await commitAndPush(t.alice, 'team');
    write(t.bob, 'logo.png', MINE);
    write(t.bob, 'readme.md', '# mine\n');
    await commitAll(t.bob, 'mine');
    await pull(t.bob);
    const c = await getConflictState(t.bob);
    assert.deepEqual(c?.files, ['logo.png', 'readme.md']);
    assert.deepEqual(c?.pick.map((p) => p.file), ['logo.png']);
    await chooseSide(t.bob, 'logo.png', 'team');
    assert.deepEqual(await unmergedFiles(t.bob), ['readme.md']);
    assert.match(read(t.bob, 'readme.md'), /<<<<<<</);
  });

  for (const [kind, committed] of [['merge', true], ['autostash', false]] as const) {
    for (const deletedBy of ['mine', 'team'] as const) {
      for (const side of ['mine', 'team'] as const) {
        test(`${kind}: ${deletedBy} deleted the file, keep "${side}"`, async () => {
          const mine = deletedBy === 'mine' ? null : 'mine\n';
          const team = deletedBy === 'team' ? null : 'team\n';
          await diverge(['notes.txt'], mine, team, committed, 'base\n');
          await pull(t.bob);
          const c = await getConflictState(t.bob);
          assert.equal(c?.kind, kind);
          assert.deepEqual(c?.pick, [{ file: 'notes.txt', reason: 'deleted', choices: [{ side: 'mine', deletes: deletedBy === 'mine' }, { side: 'team', deletes: deletedBy === 'team' }] }]);
          assert.deepEqual(await chooseSide(t.bob, 'notes.txt', side), { kind: 'ok' });
          assert.deepEqual(await unmergedFiles(t.bob), []);
          const want = side === 'mine' ? mine : team;
          assert.equal(existsSync(join(t.bob, 'notes.txt')), want !== null);
          if (want !== null) assert.equal(read(t.bob, 'notes.txt'), want);
        });
      }
    }
  }

  test('odd names: spaces, Thai, a leading dash and pathspec characters', async () => {
    const files = ['my logo.png', 'รูป ภาพ/โลโก้.png', '-x.png', 'a[b].png', ...(process.platform === 'win32' ? [] : [':(top)x.png', 'a*.png'])];
    await diverge(files, MINE, TEAM, false);
    await pull(t.bob);
    for (const [i, f] of files.entries()) {
      assert.deepEqual(await chooseSide(t.bob, f, i % 2 ? 'team' : 'mine'), { kind: 'ok' }, f);
      assert.equal((await unmergedFiles(t.bob)).length, files.length - i - 1, `${f}: only this file is settled`);
    }
    for (const [i, f] of files.entries()) assert.deepEqual(bytes(t.bob, f), i % 2 ? TEAM : MINE, f);
  });

  test('.gitattributes "binary" counts as binary too', async () => {
    write(t.alice, '.gitattributes', '*.dat binary\n');
    await diverge(['x.dat'], 'mine\n', 'team\n', true, 'base\n');
    await pull(t.bob);
    assert.equal((await getConflictState(t.bob))?.pick[0]?.reason, 'binary');
  });

  test('a file that is no longer in conflict is left alone', async () => {
    write(t.bob, 'app.txt', 'precious\n');
    assert.equal((await chooseSide(t.bob, 'app.txt', 'team')).kind, 'settled');
    assert.equal(read(t.bob, 'app.txt'), 'precious\n');
  });

  describe('.DS_Store', () => {
    test('untracking keeps the file on disk, ignores it and commits nothing', async () => {
      await diverge(['.DS_Store', 'img/.DS_Store'], MINE, TEAM, false);
      write(t.bob, '.gitignore', 'node_modules'); // no newline at the end
      await pull(t.bob);
      const head = await git(t.bob, ['rev-parse', 'HEAD']);
      assert.deepEqual(await untrackDsStore(t.bob), { kind: 'ok' });
      assert.equal(await git(t.bob, ['rev-parse', 'HEAD']), head);
      assert.deepEqual(await unmergedFiles(t.bob), []);
      assert.equal((await git(t.bob, ['ls-files', '*.DS_Store'])).trim(), '');
      assert.ok(existsSync(join(t.bob, '.DS_Store')) && existsSync(join(t.bob, 'img/.DS_Store')));
      assert.equal(read(t.bob, '.gitignore'), 'node_modules\n.DS_Store\n');
    });

    test('an existing rule is not repeated', async () => {
      await diverge(['.DS_Store'], MINE, TEAM, true);
      write(t.bob, '.gitignore', '**/.DS_Store\n');
      await pull(t.bob);
      await untrackDsStore(t.bob);
      assert.equal(read(t.bob, '.gitignore'), '**/.DS_Store\n');
    });

    test('in a merge, .gitignore becomes part of the merge commit', async () => {
      await diverge(['.DS_Store'], MINE, TEAM, true);
      await pull(t.bob);
      await untrackDsStore(t.bob);
      assert.equal((await finishMerge(t.bob)).kind, 'ok');
      assert.equal(await git(t.bob, ['show', 'HEAD:.gitignore']), '.DS_Store\n');
    });
  });
});

describe('merge.ff = only in the user\'s git config', () => {
  test('a pull with commits on both sides still merges', async () => {
    const t = await makeTeam();
    try {
      write(t.alice, 'a.txt', 'a\n');
      await commitAndPush(t.alice, 'a');
      write(t.bob, 'b.txt', 'b\n');
      await commitAll(t.bob, 'b');
      await git(t.bob, ['config', 'merge.ff', 'only']);
      assert.equal((await pull(t.bob)).kind, 'ok');
      assert.equal(read(t.bob, 'a.txt'), 'a\n');
    } finally {
      t.cleanup();
    }
  });
});
