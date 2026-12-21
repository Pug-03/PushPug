import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findGlab, glabSignedIn, glabRequester } from '../src/core/glabCli';
import { checksLineFor } from '../src/background/worker';
import type { Requester } from '../src/core/checks';

const unix = process.platform !== 'win32';

/** A stand-in `glab`: records its arguments, answers like the real one. */
function fakeGlab(script: string): { file: string; args: () => string[][]; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'pushpug-glab-'));
  const file = join(dir, 'glab');
  const log = join(dir, 'args.log');
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n${script}\n`);
  chmodSync(file, 0o755);
  return {
    file,
    args: () => readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' ')),
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test('glab: found, signed in per server, and API calls go to that server', { skip: !unix }, async () => {
  const g = fakeGlab(`case "$1" in
  --version) echo "glab 1.50.0";;
  auth) [ "$4" = "gitlab.com" ] && exit 0; exit 1;;
  api) echo '[{"id":7,"name":"test","status":"success"}]';;
esac`);
  try {
    assert.equal(await findGlab(['/nonexistent/glab', g.file]), g.file);
    assert.equal(await glabSignedIn(g.file, 'gitlab.com'), true);
    assert.equal(await glabSignedIn(g.file, 'git.example.com'), false);
    const r = await glabRequester(g.file, 'git.example.com')('/projects/a%2Fb/repository/commits/abc/statuses');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, [{ id: 7, name: 'test', status: 'success' }]);
    assert.deepEqual(g.args().at(-1), ['api', '--hostname', 'git.example.com', 'projects/a%2Fb/repository/commits/abc/statuses']);
  } finally {
    g.done();
  }
});

test('glab: an HTTP error keeps its status', { skip: !unix }, async () => {
  const g = fakeGlab(`echo "glab: 401 Unauthorized (HTTP 401)" >&2; exit 1`);
  try {
    assert.equal((await glabRequester(g.file, 'gitlab.com')('/user')).status, 401);
  } finally {
    g.done();
  }
});

test('glab: missing everywhere → null', async () => {
  assert.equal(await findGlab(['/nonexistent/glab']), null);
});

test('background: GitLab pipeline results join the alert, GitHub ones still come from gh', async () => {
  const asked: string[] = [];
  const gitlab: Requester = async (path) => {
    asked.push(path);
    return { status: 200, json: [{ id: 1, name: 'build', status: 'success' }, { id: 2, name: 'test', status: 'failed' }] };
  };
  const line = await checksLineFor('en', { forge: 'gitlab', host: 'gitlab.com', slug: 'team/app' }, 'abc', async (r) => (r.forge === 'gitlab' ? gitlab : null));
  assert.equal(line, '❌ checks failed (1 of 2)');
  assert.match(asked[0], /^\/projects\/team%2Fapp\/repository\/commits\/abc\/statuses/);
  // No signed-in CLI for that forge: nothing is added.
  assert.equal(await checksLineFor('en', { forge: 'github', slug: 'team/app' }, 'abc', async () => null), undefined);
  // Signed out on GitLab: nothing is added either.
  assert.equal(await checksLineFor('en', { forge: 'gitlab', host: 'gitlab.com', slug: 'team/app' }, 'abc', async () => async () => ({ status: 401 })), undefined);
});
