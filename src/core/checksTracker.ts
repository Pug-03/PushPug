// Follows the checks of a few commits until they finish, then says what
// happened. Polls only while something is still pending, slows down when the
// rate limit runs low, and remembers finished results. Only a failed branch tip
// is looked at again now and then: someone may re-run it.
// No `vscode` import; the extension drives it with a timer, tests with a fake clock.
import { fetchChecks, type CheckSummary, type ChecksResult, type Requester } from './checks';

/** Checks of one commit of a project (`slug`: see `remoteKey`). */
export type ChecksFetcher = (slug: string, sha: string) => Promise<ChecksResult>;

/** Runs can take a moment to appear after a push: keep asking this long when there are none yet. */
export const APPEAR_WINDOW_MS = 3 * 60_000;
/** Below this many API calls left, poll four times slower. */
export const LOW_RATE = 50;

/** How often a failed branch tip is asked about again. */
export const RECHECK_FAILED_MS = 5 * 60_000;

export interface WatchMeta {
  /** Pushed by the user (their e-mail), not a teammate. */
  mine: boolean;
  author: string;
  /** Tip of the branch (alerts and the status bar care), not just a timeline row. */
  head: boolean;
  branch: string;
}

interface Entry {
  repo: string;
  slug: string;
  sha: string;
  meta: WatchMeta;
  summary?: CheckSummary;
  sawPending: boolean;
  firstSeen: number;
  nextAt: number;
  /** The last result that was announced. */
  reported?: 'success' | 'failure';
  /** Waiting for a sign-in to its forge (GitLab); asked about again after the next one. */
  parked?: boolean;
}

export type TrackerEvent =
  | { type: 'result'; repo: string; sha: string; summary: CheckSummary; meta: WatchMeta; wasPending: boolean }
  | { type: 'recovered'; repo: string; sha: string; summary: CheckSummary; meta: WatchMeta; previousSha: string }
  | { type: 'pending'; repo: string; sha: string; summary: CheckSummary; meta: WatchMeta }
  | { type: 'needsAuth'; forge?: string }
  | { type: 'rateLimited'; resetAt?: number };

const branchKey = (repo: string, branch: string) => `${repo}\n${branch}`;

export class ChecksTracker {
  private readonly entries = new Map<string, Entry>();
  /** Last finished result of each branch's tip. */
  private readonly lastHead = new Map<string, { sha: string; state: string }>();
  /** Newest branch tip per repo. */
  private readonly tips = new Map<string, { sha: string; branch: string }>();
  private blockedUntil = 0;
  private slow = false;
  private authAsked = false;
  /** Forges whose missing sign-in was already reported. */
  private readonly askedFor = new Set<string>();
  private fetcher: ChecksFetcher | null;

  constructor(
    request: Requester | null,
    private readonly now: () => number = Date.now,
    private readonly pollMs: () => number = () => 20_000,
  ) {
    this.fetcher = request ? (slug, sha) => fetchChecks(request, slug, sha) : null;
  }

  /** null = not signed in: nothing is fetched. */
  setRequester(r: Requester | null): void {
    this.setFetcher(r ? (slug, sha) => fetchChecks(r, slug, sha) : null);
  }

  /** Several forges at once (GitHub and GitLab). A new one asks again about commits that were waiting for a sign-in. */
  setFetcher(f: ChecksFetcher | null): void {
    this.fetcher = f;
    if (!f) return;
    this.authAsked = false;
    this.askedFor.clear();
    for (const e of this.entries.values()) e.parked = false;
  }

  /** Start following a commit (no-op for non-GitHub remotes: slug null). */
  watch(repo: string, slug: string | null, sha: string, meta: WatchMeta): void {
    if (!slug) return;
    if (meta.head) this.tips.set(repo, { sha, branch: meta.branch });
    const e = this.entries.get(sha);
    if (e) {
      // The same project can be open twice: the one on this branch is told about it, the other only lists the commit.
      if (meta.head) Object.assign(e, { repo, slug, meta });
      if (meta.head && e.reported) this.remember(sha, e.reported);
      return;
    }
    this.entries.set(sha, { repo, slug, sha, meta, sawPending: false, firstSeen: this.now(), nextAt: 0 });
  }

  summary(sha: string): CheckSummary | undefined {
    return this.entries.get(sha)?.summary;
  }

  /** A repo whose branch is at this commit now. The same project can be open twice. */
  private onTip(e: Entry): { repo: string; branch: string } | undefined {
    const at = [...this.tips].filter(([, tip]) => tip.sha === e.sha).map(([repo, tip]) => ({ repo, branch: tip.branch }));
    return at.find((t) => t.repo === e.repo) ?? at[0];
  }

  private remember(sha: string, state: string): void {
    for (const [repo, tip] of this.tips) if (tip.sha === sha) this.lastHead.set(branchKey(repo, tip.branch), { sha, state });
  }

  private needsFetch(e: Entry): boolean {
    if (e.parked) return false;
    if (!e.summary) return true;
    if (e.summary.state === 'pending') return true;
    // Failed, or a re-run of it was cancelled: someone may run it again.
    if (e.reported === 'failure' && e.summary.state !== 'success') return !!this.onTip(e);
    return e.summary.state === 'none' && this.now() - e.firstSeen < APPEAR_WINDOW_MS;
  }

  /** Milliseconds until the next fetch is due, or null when nothing needs asking. */
  nextDelay(): number | null {
    if (!this.fetcher) return null;
    let soonest = Infinity;
    for (const e of this.entries.values()) if (this.needsFetch(e)) soonest = Math.min(soonest, Math.max(e.nextAt, this.blockedUntil));
    return soonest === Infinity ? null : Math.max(0, soonest - this.now());
  }

  private interval(): number {
    return this.pollMs() * (this.slow ? 4 : 1);
  }

  /** Fetch what's due and report what changed. */
  async tick(): Promise<TrackerEvent[]> {
    const events: TrackerEvent[] = [];
    if (!this.fetcher) {
      if (!this.authAsked && [...this.entries.values()].some((e) => this.needsFetch(e))) {
        this.authAsked = true;
        events.push({ type: 'needsAuth' });
      }
      return events;
    }
    const now = this.now();
    if (now < this.blockedUntil) return events;
    for (const e of [...this.entries.values()]) {
      if (!this.needsFetch(e) || e.nextAt > now) continue;
      const r = await this.fetcher(e.slug, e.sha);
      if (r.kind === 'rateLimited') {
        this.blockedUntil = r.resetAt ?? now + 15 * 60_000;
        events.push({ type: 'rateLimited', resetAt: r.resetAt });
        break;
      }
      if (r.kind === 'needsAuth' && r.forge) {
        // Only this forge's commits wait; the others carry on.
        e.parked = true;
        if (!this.askedFor.has(r.forge)) events.push({ type: 'needsAuth', forge: r.forge });
        this.askedFor.add(r.forge);
        continue;
      }
      if (r.kind === 'needsAuth') {
        this.fetcher = null;
        events.push({ type: 'needsAuth' });
        break;
      }
      if (r.kind === 'notFound') {
        this.entries.delete(e.sha); // no access, or not on GitHub: stop quietly
        continue;
      }
      if (r.kind === 'error') {
        e.nextAt = now + this.interval() * 2;
        continue;
      }
      this.slow = r.remaining !== undefined && r.remaining < LOW_RATE;
      if (r.remaining !== undefined && r.remaining <= 1 && r.resetAt) this.blockedUntil = r.resetAt;
      const before = e.summary?.state;
      e.summary = r.summary;
      const state = r.summary.state;
      // It may have been the tip when it was first seen, and an older commit by now.
      const tip = this.onTip(e);
      const repo = tip?.repo ?? e.repo;
      const branch = tip?.branch ?? e.meta.branch;
      const meta = { ...e.meta, head: !!tip, branch };
      e.nextAt = now + (state === 'failure' || (state === 'none' && e.reported) ? Math.max(RECHECK_FAILED_MS, this.interval()) : this.interval());
      if (state === 'pending') {
        if (!e.sawPending) events.push({ type: 'pending', repo, sha: e.sha, summary: r.summary, meta });
        e.sawPending = true;
        continue;
      }
      if (e.reported === 'failure' && state === 'success') {
        // The same commit, re-run.
        e.reported = state;
        if (!meta.head) continue;
        this.remember(e.sha, state);
        events.push({ type: 'recovered', repo, sha: e.sha, summary: r.summary, meta, previousSha: e.sha });
      }
      if ((state === 'success' || state === 'failure') && !e.reported && before !== state) {
        e.reported = state;
        events.push({ type: 'result', repo, sha: e.sha, summary: r.summary, meta, wasPending: e.sawPending });
        if (meta.head) {
          const prev = this.lastHead.get(branchKey(repo, branch));
          if (prev && prev.sha !== e.sha && prev.state === 'failure' && state === 'success') {
            events.push({ type: 'recovered', repo, sha: e.sha, summary: r.summary, meta, previousSha: prev.sha });
          }
          this.remember(e.sha, state);
        }
      }
    }
    return events;
  }
}
