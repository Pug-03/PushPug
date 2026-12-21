import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksSecret, parseStatus, suggestMessage, type Change } from '../src/core/commitMessage';

const c = (kind: Change['kind'], path: string, from?: string): Change => ({ kind, path, ...(from ? { from } : {}) });

test('reads git status: new, changed, deleted, renamed, and added then deleted again', () => {
  const z = ['?? new.txt', ' M app.ts', 'M  staged.ts', ' D gone.ts', 'D  rm.ts', 'R  b.ts', 'a.ts', 'AD temp.ts', 'A  added.ts', 'MM both.ts'].join('\0') + '\0';
  assert.deepEqual(parseStatus(z), [
    c('added', 'new.txt'),
    c('modified', 'app.ts'),
    c('modified', 'staged.ts'),
    c('deleted', 'gone.ts'),
    c('deleted', 'rm.ts'),
    c('renamed', 'b.ts', 'a.ts'),
    c('added', 'added.ts'),
    c('modified', 'both.ts'),
  ]);
});

test('one file: says what happened to it', () => {
  assert.equal(suggestMessage([c('modified', 'src/app.ts')]), 'Update app.ts');
  assert.equal(suggestMessage([c('added', 'docs/guide.md')]), 'Add guide.md');
  assert.equal(suggestMessage([c('deleted', 'old.js')]), 'Remove old.js');
  assert.equal(suggestMessage([c('renamed', 'src/new.ts', 'src/old.ts')]), 'Rename old.ts to new.ts');
});

test('a few files: names them, grouped by what happened', () => {
  assert.equal(suggestMessage([c('modified', 'a.ts'), c('modified', 'b.ts')]), 'Update a.ts and b.ts');
  assert.equal(suggestMessage([c('modified', 'a.ts'), c('added', 'b.ts'), c('modified', 'c.ts')]), 'Add b.ts, update a.ts and c.ts');
});

test('many files: counts them, in their common folder', () => {
  const many = ['Login.tsx', 'Home.tsx', 'Cart.tsx', 'Menu.tsx'].map((f) => c('modified', `src/pages/${f}`));
  assert.equal(suggestMessage(many), 'Update 4 files in src/pages');
  assert.equal(suggestMessage([...many, c('added', 'src/pages/New.tsx'), c('deleted', 'README.md')]), 'Add 1 file, update 4 files, remove 1 file');
});

test('a message that would be too long counts instead', () => {
  const long = 'a-really-long-file-name-that-goes-on-and-on-and-on.ts';
  const msg = suggestMessage([c('modified', long), c('modified', `x-${long}`)]);
  assert.equal(msg, 'Update 2 files');
  assert.equal(suggestMessage([]), '');
});

test('spots new files that look like passwords or keys, not their examples', () => {
  const changes = ['.env', '.env.local', '.env.example', 'config/server.pem', 'keys/id_ed25519', 'credentials.json', 'src/app.ts', 'secrets.yml', 'README.key.md'].map((p) => c('added', p));
  assert.deepEqual(looksSecret([...changes, c('modified', '.env.production')]), ['.env', '.env.local', 'config/server.pem', 'keys/id_ed25519', 'credentials.json', 'secrets.yml']);
});
