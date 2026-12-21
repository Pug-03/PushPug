// GitLab: pipeline jobs of a commit (as checks) and merge requests (as pull requests), so the rest of PushPug
// treats GitLab like GitHub. No `vscode` import; tested against a fake GitLab. Paths are relative to /api/v4.
import { summarize, tailLog, explainFailure, type ApiResponse, type CheckItem, type CheckState, type ChecksResult, type FailureDetail, type Requester } from './checks';
import type { CreateResult, PrLookup, PrStatus, PullRequest } from './pullRequests';

const project = (slug: string) => `/projects/${encodeURIComponent(slug)}`;

async function call(request: Requester, path: string, opts?: Parameters<Requester>[1]): Promise<ApiResponse> {
  try {
    return await request(path, opts);
  } catch {
    return { status: 0 };
  }
}

/** GitLab's explanation of a failed request: `message` (text, list or field → errors) or `error`. */
export function gitlabMessage(json: unknown): string | undefined {
  const j = json as { message?: unknown; error?: string } | undefined;
  const m = j?.message;
  if (typeof m === 'string') return m;
  if (Array.isArray(m)) return m.join('; ');
  if (m && typeof m === 'object') return Object.entries(m as Record<string, unknown>).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(', ') : v}`).join('; ');
  return j?.error;
}

function failed(r: ApiResponse): Exclude<PrLookup, { kind: 'ok' }> | null {
  if (r.status === 429) return { kind: 'rateLimited', resetAt: r.resetAt };
  if (r.status === 401) return { kind: 'needsAuth' };
  if (r.status === 0 || r.status >= 400) return { kind: 'error', status: r.status, message: gitlabMessage(r.json) };
  return null;
}

// ---------- checks ----------

interface ApiStatus {
  id: number;
  name: string;
  status: string;
  allow_failure?: boolean;
  created_at?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  target_url?: string | null;
}

function jobState(status: string, allowFailure?: boolean): CheckState {
  if (status === 'success') return 'success';
  if (status === 'failed') return allowFailure ? 'skipped' : 'failure';
  if (status === 'canceled') return 'cancelled';
  if (status === 'skipped' || status === 'manual') return 'skipped';
  return 'pending'; // created, waiting_for_resource, preparing, pending, running, scheduled
}

const time = (s?: string | null) => (s ? Date.parse(s) : undefined);

/** One item per job: GitLab's commit statuses are the pipeline's jobs (and statuses other tools posted). */
export function parseGitlabStatuses(json: unknown): CheckItem[] {
  const list = (Array.isArray(json) ? json : []) as ApiStatus[];
  return list.map((s) => ({
    id: `gl-${s.id}`,
    name: s.name,
    state: jobState(s.status, s.allow_failure),
    conclusion: s.status,
    startedAt: time(s.started_at ?? s.created_at),
    completedAt: time(s.finished_at),
    url: s.target_url ?? undefined,
    // A job's status links to /-/jobs/<id>: its log can be read.
    jobId: s.target_url && /\/-\/jobs\/\d+/.test(s.target_url) ? s.id : undefined,
  }));
}

export async function fetchGitlabChecks(request: Requester, slug: string, sha: string): Promise<ChecksResult> {
  const r = await call(request, `${project(slug)}/repository/commits/${sha}/statuses?per_page=100`);
  if (r.status === 429) return { kind: 'rateLimited', resetAt: r.resetAt };
  if (r.status === 401) return { kind: 'needsAuth' };
  if (r.status === 404 || r.status === 403) return { kind: 'notFound' };
  if (r.status === 0 || r.status >= 400) return { kind: 'error', status: r.status };
  return { kind: 'ok', summary: summarize(parseGitlabStatuses(r.json)), remaining: r.remaining, resetAt: r.resetAt };
}

/** Section markers and carriage returns of a GitLab job log removed. */
export function cleanGitlabLog(raw: string): string {
  return raw.replace(/\u001b\[0K/g, '').replace(/section_(start|end):\d+:[^\r\n]*?(\r|\n|$)/g, '').replace(/\r(?!\n)/g, '\n');
}

export async function fetchGitlabFailureDetail(request: Requester, slug: string, item: CheckItem): Promise<FailureDetail> {
  if (!item.jobId) return { log: [], url: item.url };
  const r = await call(request, `${project(slug)}/jobs/${item.jobId}/trace`, { raw: true });
  const log = r.status === 200 && r.text ? tailLog(cleanGitlabLog(r.text)) : [];
  return { step: item.name, log, kind: explainFailure(item.name, log, item.conclusion), url: item.url };
}

// ---------- merge requests ----------

interface ApiMr {
  iid: number;
  title: string;
  web_url: string;
  state: 'opened' | 'closed' | 'merged' | 'locked';
  draft?: boolean;
  work_in_progress?: boolean;
  has_conflicts?: boolean;
  created_at?: string;
  author?: { username?: string };
  source_branch: string;
  target_branch: string;
  sha?: string;
}

export function parseMergeRequest(json: unknown): PullRequest | null {
  const m = json as ApiMr | undefined;
  if (!m || typeof m.iid !== 'number' || !m.source_branch) return null;
  let status: PrStatus;
  if (m.state === 'merged') status = 'merged';
  else if (m.state === 'closed') status = 'closed';
  else if (m.has_conflicts) status = 'conflict';
  else status = m.draft || m.work_in_progress ? 'draft' : 'open';
  return {
    number: m.iid,
    title: m.title,
    url: m.web_url,
    status,
    head: m.source_branch,
    base: m.target_branch,
    headSha: m.sha ?? '',
    author: m.author?.username ?? '',
    createdAt: m.created_at ? Date.parse(m.created_at) : 0,
  };
}

/** The newest merge request from this branch: an open one first, else the latest merged or closed one. */
export async function findMergeRequest(request: Requester, slug: string, branch: string): Promise<PrLookup> {
  const r = await call(request, `${project(slug)}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=created_at&sort=desc&per_page=10`);
  const bad = failed(r);
  if (bad) return bad;
  const all = (Array.isArray(r.json) ? r.json : []).map(parseMergeRequest).filter((p): p is PullRequest => !!p && p.head === branch);
  return { kind: 'ok', pr: all.find((p) => p.status !== 'closed' && p.status !== 'merged') ?? all[0] ?? null };
}

export async function createMergeRequest(request: Requester, slug: string, pr: { title: string; body: string; head: string; base: string }): Promise<CreateResult> {
  const r = await call(request, `${project(slug)}/merge_requests`, {
    method: 'POST',
    body: { source_branch: pr.head, target_branch: pr.base, title: pr.title, description: pr.body },
  });
  if (r.status === 201 || r.status === 200) {
    const created = parseMergeRequest(r.json);
    if (created) return { kind: 'created', pr: created };
  }
  const msg = gitlabMessage(r.json) ?? '';
  if (r.status === 409 || /already exists/i.test(msg)) {
    const found = await findMergeRequest(request, slug, pr.head);
    if (found.kind === 'ok' && found.pr) return { kind: 'exists', pr: found.pr };
  }
  if (/no commits|nothing to merge|same as/i.test(msg)) return { kind: 'noCommits' };
  return failed(r) ?? { kind: 'error', status: r.status, message: msg || undefined };
}

export async function listOpenMergeRequests(request: Requester, slug: string): Promise<PullRequest[] | null> {
  const r = await call(request, `${project(slug)}/merge_requests?state=opened&order_by=created_at&sort=desc&per_page=30`);
  if (failed(r) || !Array.isArray(r.json)) return null;
  return r.json.map(parseMergeRequest).filter((p): p is PullRequest => !!p);
}

export async function currentGitlabLogin(request: Requester): Promise<string | null> {
  const r = await call(request, '/user');
  const name = (r.json as { username?: string } | undefined)?.username;
  return r.status === 200 && name ? name : null;
}

/** GitLab's "New merge request" page, for when PushPug can't create it itself. */
export function newMergeRequestUrl(host: string, slug: string, base: string, branch: string): string {
  const q = new URLSearchParams({ 'merge_request[source_branch]': branch, 'merge_request[target_branch]': base });
  return `https://${host}/${slug}/-/merge_requests/new?${q}`;
}

/** Where a personal access token for PushPug is made: named, with the "api" scope ticked. */
export function tokenPageUrl(host: string): string {
  return `https://${host}/-/user_settings/personal_access_tokens?name=PushPug&scopes=api`;
}
