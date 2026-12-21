// GitLab: which remotes are GitLab, pipeline jobs as checks, merge requests as pull requests. Against a fake GitLab.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { ApiResponse, Requester } from '../src/core/checks';
import { gitlabRemote, parseRemote, remoteFromKey, remoteKey } from '../src/core/ciRuns';
import {
  cleanGitlabLog,
  createMergeRequest,
  fetchGitlabChecks,
  fetchGitlabFailureDetail,
  findMergeRequest,
  listOpenMergeRequests,
  newMergeRequestUrl,
  parseMergeRequest,
} from '../src/core/gitlab';
import { newPrUrl, prListUrl } from '../src/core/forge';
import { ChecksTracker } from '../src/core/checksTracker';

const SLUG = 'pug-team/web/app';
const P = `/projects/${encodeURIComponent(SLUG)}`;

function fakeGitLab(routes: Record<string, ApiResponse | ((body: unknown) => ApiResponse)>): Requester & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (path: string, opts?: { method?: string; body?: unknown }) => {
    const key = `${opts?.method ?? 'GET'} ${path.split('?')[0]}`;
    calls.push(`${opts?.method ?? 'GET'} ${path}`);
    const r = routes[key];
    if (!r) return { status: 404, json: { message: '404 Not found' } };
    return typeof r === 'function' ? r(opts?.body) : r;
  }) as Requester & { calls: string[] };
  fn.calls = calls;
  return fn;
}

const mr = (iid: number, over: Record<string, unknown> = {}) => ({
  iid,
  title: `MR ${iid}`,
  web_url: `https://gitlab.com/${SLUG}/-/merge_requests/${iid}`,
  state: 'opened',
  draft: false,
  has_conflicts: false,
  created_at: '2026-12-20T03:00:00Z',
  author: { username: 'bob' },
  source_branch: 'task/x',
  target_branch: 'main',
  sha: `sha${iid}`,
  ...over,
});

describe('GitLab remotes', () => {
  test('gitlab.com over https, ssh and the short ssh form, with subgroups', () => {
    for (const url of [
      'https://gitlab.com/pug-team/web/app.git',
      'https://oauth2:secret@gitlab.com/pug-team/web/app',
      'git@gitlab.com:pug-team/web/app.git',
      'ssh://git@gitlab.com:2222/pug-team/web/app.git',
    ]) {
      assert.deepEqual(gitlabRemote(url), { host: 'gitlab.com', slug: SLUG }, url);
    }
  });
  test('a company server: by its name, or listed in the setting', () => {
    assert.deepEqual(gitlabRemote('https://gitlab.example.com/team/app.git'), { host: 'gitlab.example.com', slug: 'team/app' });
    assert.deepEqual(gitlabRemote('git@code-gitlab.corp:team/app.git'), { host: 'code-gitlab.corp', slug: 'team/app' });
    assert.equal(gitlabRemote('https://git.example.com/team/app.git'), null);
    assert.deepEqual(gitlabRemote('https://git.example.com/team/app.git', ['git.example.com']), { host: 'git.example.com', slug: 'team/app' });
  });
  test('not GitLab: GitHub, a bare folder, a project without a group', () => {
    assert.deepEqual(parseRemote('git@github.com:pug/app.git'), { forge: 'github', slug: 'pug/app' });
    assert.equal(parseRemote('/srv/git/app.git'), null);
    assert.equal(parseRemote('https://gitlab.com/app.git'), null);
    assert.equal(parseRemote('https://bitbucket.org/team/app.git'), null);
  });
  test('the key of a project goes both ways; GitHub keys stay as before', () => {
    const gl = parseRemote('https://gitlab.example.com/team/app.git')!;
    assert.equal(remoteKey(gl), 'gitlab:gitlab.example.com/team/app');
    assert.deepEqual(remoteFromKey(remoteKey(gl)), gl);
    assert.equal(remoteKey({ forge: 'github', slug: 'pug/app' }), 'pug/app');
    assert.deepEqual(remoteFromKey('pug/app'), { forge: 'github', slug: 'pug/app' });
  });
  test('pages: new merge request and the list', () => {
    const gl = { forge: 'gitlab' as const, host: 'gitlab.com', slug: SLUG };
    assert.equal(newPrUrl(gl, 'main', 'task/x'), newMergeRequestUrl('gitlab.com', SLUG, 'main', 'task/x'));
    assert.match(newPrUrl(gl, 'main', 'task/x'), /^https:\/\/gitlab\.com\/pug-team\/web\/app\/-\/merge_requests\/new\?merge_request%5Bsource_branch%5D=task%2Fx&merge_request%5Btarget_branch%5D=main$/);
    assert.equal(prListUrl(gl), `https://gitlab.com/${SLUG}/-/merge_requests`);
  });
});

describe('GitLab pipeline jobs', () => {
  const statuses = [
    { id: 11, name: 'test', status: 'failed', started_at: '2026-12-20T03:00:00Z', finished_at: '2026-12-20T03:01:15Z', target_url: `https://gitlab.com/${SLUG}/-/jobs/11` },
    { id: 12, name: 'lint', status: 'success', target_url: `https://gitlab.com/${SLUG}/-/jobs/12` },
    { id: 13, name: 'flaky', status: 'failed', allow_failure: true },
    { id: 14, name: 'deploy', status: 'manual' },
  ];
  test('jobs become checks: an allowed failure and a manual job don\'t count', async () => {
    const gl = fakeGitLab({ [`GET ${P}/repository/commits/abc/statuses`]: { status: 200, json: statuses } });
    const r = await fetchGitlabChecks(gl, SLUG, 'abc');
    assert.equal(r.kind, 'ok');
    if (r.kind !== 'ok') return;
    assert.equal(r.summary.state, 'failure');
    assert.deepEqual([r.summary.passed, r.summary.total], [1, 2]);
    assert.deepEqual(r.summary.failed.map((f) => [f.name, f.jobId]), [['test', 11]]);
    assert.equal(r.summary.items.find((i) => i.name === 'test')!.completedAt! - r.summary.items.find((i) => i.name === 'test')!.startedAt!, 75_000);
  });
  test('running jobs are pending; no sign-in and no access are told apart', async () => {
    const running = fakeGitLab({ [`GET ${P}/repository/commits/abc/statuses`]: { status: 200, json: [{ id: 1, name: 'test', status: 'running' }] } });
    const r = await fetchGitlabChecks(running, SLUG, 'abc');
    assert.equal(r.kind === 'ok' && r.summary.state, 'pending');
    assert.equal((await fetchGitlabChecks(fakeGitLab({ [`GET ${P}/repository/commits/abc/statuses`]: { status: 401 } }), SLUG, 'abc')).kind, 'needsAuth');
    assert.equal((await fetchGitlabChecks(fakeGitLab({}), SLUG, 'abc')).kind, 'notFound');
  });
  test('why a job failed: the end of its log, without GitLab\'s section markers', async () => {
    const trace = 'section_start:1:prepare\r\u001b[0K\u001b[32;1mPreparing\u001b[0;m\nsection_end:1:prepare\r\u001b[0K\n$ npm test\nnot ok 1 - login works\n  AssertionError: 401 !== 200\nERROR: Job failed: exit code 1\n';
    const gl = fakeGitLab({ [`GET ${P}/jobs/11/trace`]: { status: 200, text: trace } });
    const d = await fetchGitlabFailureDetail(gl, SLUG, { id: 'gl-11', name: 'test', state: 'failure', conclusion: 'failed', jobId: 11, url: 'u' });
    assert.equal(d.step, 'test');
    assert.equal(d.kind, 'tests');
    assert.ok(d.log.includes('not ok 1 - login works'));
    assert.ok(!d.log.some((l) => /section_/.test(l)), d.log.join('|'));
    assert.doesNotMatch(cleanGitlabLog('a\rb'), /\r/);
  });
});

describe('GitLab merge requests', () => {
  test('status: open, draft, conflict, merged, closed', () => {
    assert.equal(parseMergeRequest(mr(1))!.status, 'open');
    assert.equal(parseMergeRequest(mr(1, { draft: true }))!.status, 'draft');
    assert.equal(parseMergeRequest(mr(1, { has_conflicts: true }))!.status, 'conflict');
    assert.equal(parseMergeRequest(mr(1, { state: 'merged', has_conflicts: true }))!.status, 'merged');
    assert.equal(parseMergeRequest(mr(1, { state: 'closed' }))!.status, 'closed');
    assert.deepEqual(
      (({ number, head, base, headSha, author }) => ({ number, head, base, headSha, author }))(parseMergeRequest(mr(7))!),
      { number: 7, head: 'task/x', base: 'main', headSha: 'sha7', author: 'bob' },
    );
  });
  test('finds the open one of a branch before older merged ones', async () => {
    const gl = fakeGitLab({ [`GET ${P}/merge_requests`]: { status: 200, json: [mr(9, { state: 'merged' }), mr(8), mr(7, { source_branch: 'other' })] } });
    const r = await findMergeRequest(gl, SLUG, 'task/x');
    assert.equal(r.kind === 'ok' && r.pr?.number, 8);
    assert.match(gl.calls[0], /source_branch=task%2Fx&state=all/);
  });
  test('creates one; one that already exists is found instead', async () => {
    let sent: unknown;
    const created = await createMergeRequest(fakeGitLab({ [`POST ${P}/merge_requests`]: (b) => ((sent = b), { status: 201, json: mr(3) }) }), SLUG, { title: 'T', body: 'B', head: 'task/x', base: 'main' });
    assert.equal(created.kind === 'created' && created.pr.number, 3);
    assert.deepEqual(sent, { source_branch: 'task/x', target_branch: 'main', title: 'T', description: 'B' });
    const exists = await createMergeRequest(
      fakeGitLab({
        [`POST ${P}/merge_requests`]: { status: 409, json: { message: ['Another open merge request already exists for this source branch: !4'] } },
        [`GET ${P}/merge_requests`]: { status: 200, json: [mr(4)] },
      }),
      SLUG,
      { title: 'T', body: 'B', head: 'task/x', base: 'main' },
    );
    assert.equal(exists.kind === 'exists' && exists.pr.number, 4);
    assert.equal((await createMergeRequest(fakeGitLab({ [`POST ${P}/merge_requests`]: { status: 401 } }), SLUG, { title: 'T', body: '', head: 'a', base: 'main' })).kind, 'needsAuth');
  });
  test('lists the open ones', async () => {
    const list = await listOpenMergeRequests(fakeGitLab({ [`GET ${P}/merge_requests`]: { status: 200, json: [mr(2), mr(1)] } }), SLUG);
    assert.deepEqual(list?.map((p) => p.number), [2, 1]);
  });
});

describe('checks of GitHub and GitLab projects together', () => {
  test('a GitLab server without a sign-in waits on its own; GitHub carries on', async () => {
    const asked: string[] = [];
    let now = 0;
    const tr = new ChecksTracker(null, () => now);
    tr.setFetcher(async (slug) => {
      asked.push(slug);
      if (slug.startsWith('gitlab:')) return { kind: 'needsAuth', forge: 'gitlab.com' };
      return { kind: 'ok', summary: { state: 'pending', total: 1, passed: 0, pending: 1, failed: [], items: [] } };
    });
    const meta = { mine: true, author: 'me', head: true, branch: 'main' };
    tr.watch('a', 'pug/app', 's1', meta);
    tr.watch('b', `gitlab:gitlab.com/${SLUG}`, 's2', meta);
    tr.watch('c', `gitlab:gitlab.com/${SLUG}`, 's3', meta);
    const first = await tr.tick();
    assert.deepEqual(first.filter((e) => e.type === 'needsAuth'), [{ type: 'needsAuth', forge: 'gitlab.com' }], 'asked once for the server');
    asked.length = 0;
    now += 60_000;
    await tr.tick();
    assert.deepEqual(asked, ['pug/app'], 'GitLab commits wait for the sign-in');
    tr.setFetcher(async () => ({ kind: 'ok', summary: { state: 'success', total: 1, passed: 1, pending: 0, failed: [], items: [] } }));
    assert.equal(tr.nextDelay(), 0, 'a sign-in asks about them again');
  });
});
