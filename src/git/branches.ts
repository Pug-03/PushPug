// Task branches for the pull request workflow: start a branch from the latest
// main, move commits made on main by mistake onto a branch, push a branch,
// and go back to main once the pull request is merged. No `vscode` import;
// tested against real repos.
import { LOCAL_TIMEOUT_MS, runGit, splitZ, type GitOptions, type GitResult } from './exec';
import { fold, foldersOf, ignoresCase, isFinderFile, kindOnDisk, removeFinderFile, untrackedIn } from './localFiles';
import { classifyError, currentBranch, remoteOfBranch, revParse, upstreamOf, commitsBetween, failureCode, type Commit, type ErrorCode } from './repo';
import { getConflictState } from './conflicts';

export interface TaskBase {
  /** Remote the pull requests go to, usually "origin". */
  remote: string;
  /** The team's main branch on that remote, e.g. "main". */
  base: string;
  /** Remote-tracking ref of the main branch, e.g. "refs/remotes/origin/main" (in full: "origin/main" can also be a local branch). */
  baseRef: string;
}

/** The current branch's remote, else "origin", else the first remote. */
export async function primaryRemote(root: string, opts?: GitOptions): Promise<string | null> {
  const branch = await currentBranch(root, opts);
  const tracked = branch ? await remoteOfBranch(root, branch, opts) : null;
  if (tracked) return tracked;
  const r = await runGit(root, ['remote'], opts);
  const remotes = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  return remotes.includes('origin') ? 'origin' : (remotes[0] ?? null);
}

/** The remote's default branch: `<remote>/HEAD`, else main / master. */
export async function defaultBranch(root: string, remote: string, opts?: GitOptions): Promise<string | null> {
  const refs = `refs/remotes/${remote}/`;
  const head = (await runGit(root, ['symbolic-ref', '-q', `${refs}HEAD`], opts)).stdout.trim();
  // It can point at a branch that is gone: the remote renamed master to main.
  if (head.startsWith(refs) && (await revParse(root, head, opts))) return head.slice(refs.length);
  for (const name of ['main', 'master']) {
    if (await revParse(root, `refs/remotes/${remote}/${name}`, opts)) return name;
  }
  return null;
}

export async function taskBase(root: string, opts?: GitOptions): Promise<TaskBase | null> {
  const remote = await primaryRemote(root, opts);
  if (!remote) return null;
  const base = await defaultBranch(root, remote, opts);
  return base ? { remote, base, baseRef: `refs/remotes/${remote}/${base}` } : null;
}

/** "Fix login page" → "task/fix-login-page"; Thai letters are kept. */
export function suggestBranchName(text: string, now = new Date()): string {
  const slug = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  if (slug) return `task/${slug}`;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `task/${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/**
 * suggestBranchName plus a free name in this repo: "task/fix-login", else
 * "task/fix-login-2", -3…; if a branch called "task" blocks every "task/…"
 * name, the same with "task-fix-login".
 */
export async function availableBranchName(root: string, text: string, opts?: GitOptions): Promise<string> {
  let base = suggestBranchName(text);
  let name = base;
  for (let i = 2; i < 1000; i++) {
    const check = await checkBranchName(root, name, opts);
    if (check === 'blocked' && base.startsWith('task/')) {
      base = `task-${base.slice('task/'.length)}`;
      name = base;
      i = 1;
      continue;
    }
    if (check !== 'exists') return name;
    name = `${base}-${i}`;
  }
  return name;
}

/**
 * Looks at local branches and, as of the last fetch, the remote's.
 * exists  – a branch with this name, or one under it ("name/…"), exists:
 *           adding a suffix ("name-2") fixes it
 * blocked – a branch named like one of its parent folders exists ("task"
 *           blocks "task/fix-login"): no suffix can fix it
 */
export type NameCheck = 'ok' | 'invalid' | 'exists' | 'blocked';

export async function checkBranchName(root: string, name: string, opts?: GitOptions): Promise<NameCheck> {
  if (!name.trim() || /\s/.test(name)) return 'invalid';
  const r = await runGit(root, ['check-ref-format', '--branch', name], opts);
  if (r.code !== 0) return 'invalid';
  // A teammate's branch counts as well: pushing to its name would be rejected, or land in their work.
  const remote = await primaryRemote(root, opts);
  const parents = foldersOf(name);
  let blocked = false;
  for (const refs of ['refs/heads', ...(remote ? [`refs/remotes/${remote}`] : [])]) {
    if (await revParse(root, `${refs}/${name}`, opts)) return 'exists';
    const under = await runGit(root, ['for-each-ref', '--count=1', '--format=x', `${refs}/${name}/`], opts);
    if (under.stdout.trim()) return 'exists';
    for (const parent of parents) blocked ||= !!(await revParse(root, `${refs}/${parent}`, opts));
  }
  if (blocked) return 'blocked';
  return 'ok';
}

/** For BranchResult: a blocked name is reported like a taken one. */
function nameProblem(check: Exclude<NameCheck, 'ok'>): BranchResult {
  return { kind: check === 'blocked' ? 'exists' : check };
}

/** Commits on HEAD that the main branch doesn't have yet (newest first). */
export async function commitsNotOnBase(root: string, baseRef: string, opts?: GitOptions): Promise<Commit[]> {
  return commitsBetween(root, `${baseRef}..HEAD`, 50, opts).catch(() => []); // no such branch (yet)
}

export type BranchResult =
  | { kind: 'ok'; branch: string }
  | { kind: 'invalid' }
  | { kind: 'exists' }
  | { kind: 'noBase' }
  | { kind: 'conflict' }
  | { kind: 'localChanges'; files: string[] }
  | { kind: 'error'; code: ErrorCode; message: string };

/** Files and folders git stopped for. */
function filesFromLocalChangesError(output: string): string[] {
  const m = output.match(/would be (?:overwritten|removed) by (?:checkout|merge):\n([\s\S]*?)\n(?:Please|Aborting)/);
  const folders = output.match(/would lose untracked files in them:\n([\s\S]*?)\n\s*(?:error:|Aborting)/);
  return [m, folders].flatMap((x) => (x ? x[1].split('\n').map((s) => s.trim()).filter(Boolean) : []));
}

/** Only for commands that don't use the network. */
function failure(output: string): BranchResult {
  const files = filesFromLocalChangesError(output);
  const named = files.filter((f) => !isFinderFile(f));
  if (files.length) return { kind: 'localChanges', files: named.length ? named : files };
  return { kind: 'error', code: classifyError(output), message: output.trim() };
}

/** As if git had refused. */
const refuse = (files: string[]): GitResult => ({ code: 1, stdout: '', stderr: `error: would be overwritten by checkout:\n${files.map((f) => `\t${f}`).join('\n')}\nAborting` });

/**
 * Staged work that git would delete without a word when switching to `ref`: one of the files
 * that differ between here and there is where its folder is, is in a folder where it is, or
 * has its name in another case.
 */
async function stagedInTheWay(root: string, ref: string, opts: GitOptions): Promise<string[]> {
  const files = async (...args: string[]) => splitZ((await runGit(root, ['diff', '--name-only', '-z', '--no-renames', ...args, '--'], opts)).stdout);
  const staged = await files('--cached', '--diff-filter=AM', 'HEAD');
  if (!staged.length) return [];
  const same = (await ignoresCase(root, opts)) ? fold : (f: string) => f;
  const changing = await files('HEAD', ref); // nothing for a new branch made right here
  const names = new Set(changing.map(same));
  const folders = new Set(changing.flatMap(foldersOf).map(same));
  const mine = new Set(staged);
  const otherCase = new Set(changing.filter((f) => !mine.has(f)).map(same));
  return [...new Set(staged.flatMap((f) => [...foldersOf(f).filter((folder) => names.has(same(folder))), ...(otherCase.has(same(f)) || folders.has(same(f)) ? [f] : [])]))];
}

/** `git checkout` that doesn't replace ignored files (a local config.json) without a word. A .DS_Store makes way. */
async function checkout(root: string, args: string[], opts: GitOptions) {
  const local = { timeoutMs: LOCAL_TIMEOUT_MS, ...opts };
  const lost = await stagedInTheWay(root, args[args.length - 1], opts);
  if (lost.length) return refuse(lost);
  const stoppedTracking: string[] = [];
  for (let i = 0; ; i++) {
    const r = await runGit(root, ['checkout', '--no-overwrite-ignore', ...args], local);
    if (r.code === 0) {
      if (stoppedTracking.length) await runGit(root, ['--literal-pathspecs', 'rm', '-q', '-f', '--cached', '--ignore-unmatch', '--', ...stoppedTracking], local);
      return r;
    }
    const named = filesFromLocalChangesError(r.stderr);
    const folders = named.filter((f) => !isFinderFile(f));
    const inside = await untrackedIn(root, folders, opts);
    const clear = folders.every((f) => inside.some((x) => x.startsWith(`${f}/`))) && inside.every(isFinderFile);
    if (i === 3 || !named.length || !clear) return r; // a few times: git names changed files, untracked files and folders separately
    // Putting "notes/.DS_Store" back would replace a file of the user called "notes".
    const files = named.filter(isFinderFile).flatMap((f) => foldersOf(f).filter((folder) => kindOnDisk(root, folder) === 'file'));
    if (files.length) return refuse([...new Set(files)]);
    for (const f of [...named.filter(isFinderFile), ...inside]) {
      const tracked = (await runGit(root, ['--literal-pathspecs', 'ls-files', '--', f], opts)).stdout.trim();
      const restored = (await runGit(root, ['--literal-pathspecs', 'checkout', 'HEAD', '--', f], opts)).code === 0;
      if (restored && !tracked) stoppedTracking.push(f);
      if (restored) continue;
      await runGit(root, ['--literal-pathspecs', 'rm', '-q', '-f', '--cached', '--ignore-unmatch', '--', f], opts); // staged, new
      removeFinderFile(root, f);
    }
  }
}

export async function fetchBase(root: string, base: TaskBase, opts?: GitOptions): Promise<{ ok: true } | { ok: false; code: ErrorCode; message: string }> {
  const r = await runGit(root, ['fetch', '--quiet', base.remote], { timeoutMs: 90_000, ...opts });
  if (r.code === 0) return { ok: true };
  return { ok: false, code: failureCode(r.code, r.stderr), message: r.stderr.trim() };
}

/**
 * "Start a new task": fetch, then a new branch from the latest main. Uncommitted
 * work comes along (git refuses, and nothing changes, if that's impossible).
 */
export async function startTask(root: string, name: string, base: TaskBase, opts: GitOptions = {}): Promise<BranchResult> {
  const check = await checkBranchName(root, name, opts);
  if (check !== 'ok') return nameProblem(check);
  if (await getConflictState(root, opts)) return { kind: 'conflict' };
  const f = await fetchBase(root, base, opts);
  if (!f.ok) return { kind: 'error', code: f.code, message: f.message };
  if (!(await revParse(root, base.baseRef, opts))) return { kind: 'noBase' };
  // The fetch may have brought in a teammate's branch with this name.
  const recheck = await checkBranchName(root, name, opts);
  if (recheck !== 'ok') return nameProblem(recheck);
  const r = await checkout(root, ['--no-track', '-b', name, base.baseRef], opts);
  if (r.code !== 0) return failure(`${r.stdout}\n${r.stderr}`);
  return { kind: 'ok', branch: name };
}

/**
 * Commits were made on main but main only accepts pull requests: put them on a
 * new branch (switching to it, uncommitted work included) and move the local
 * main back to the remote's main. Nothing is lost: the commits are on the branch.
 */
export async function moveCommitsToBranch(root: string, name: string, base: TaskBase, opts: GitOptions = {}): Promise<BranchResult> {
  const check = await checkBranchName(root, name, opts);
  if (check !== 'ok') return nameProblem(check);
  if (await getConflictState(root, opts)) return { kind: 'conflict' };
  const local = await currentBranch(root, opts);
  if (local !== base.base) return { kind: 'error', code: 'other', message: `not on ${base.base}` };
  if (!(await revParse(root, base.baseRef, opts))) return { kind: 'noBase' };
  const r = await checkout(root, ['-b', name], opts);
  if (r.code !== 0) return failure(`${r.stdout}\n${r.stderr}`);
  // Safe now that HEAD is the new branch: main itself isn't checked out.
  await runGit(root, ['branch', '-f', base.base, base.baseRef], opts);
  return { kind: 'ok', branch: name };
}

export type PushBranchResult =
  | { kind: 'ok' }
  | { kind: 'rejected'; message: string }
  | { kind: 'protected'; message: string }
  | { kind: 'error'; code: ErrorCode; message: string };

/**
 * GitHub / GitLab refusing a push because the branch only accepts pull requests.
 * GitHub's GH013 alone isn't enough: the same code is used for other rules, e.g.
 * push protection refusing a commit that contains a password or API key.
 */
export function isProtectedRejection(output: string): boolean {
  return /GH006|protected branch|Changes must be made through a pull request|not allowed to push code to protected branches/i.test(output);
}

/** The remote has commits we don't: merge them in first. */
export function isRejected(output: string): boolean {
  return /\[rejected\]|non-fast-forward|fetch first|Updates were rejected/i.test(output);
}

/** Push the task branch and make it track the remote branch. */
export async function pushBranch(root: string, remote: string, branch: string, opts: GitOptions = {}): Promise<PushBranchResult> {
  const r = await runGit(root, ['push', '--set-upstream', remote, `refs/heads/${branch}:refs/heads/${branch}`], { timeoutMs: 120_000, ...opts });
  const out = `${r.stdout}\n${r.stderr}`.trim();
  if (r.code === 0) {
    // A clone of only main doesn't know the branch it just pushed.
    if ((await currentBranch(root, opts)) === branch && !(await upstreamOf(root, opts))) await trackRemoteBranch(root, remote, branch, opts);
    return { kind: 'ok' };
  }
  if (isProtectedRejection(out)) return { kind: 'protected', message: out };
  if (isRejected(out)) return { kind: 'rejected', message: out };
  return { kind: 'error', code: failureCode(r.code, out), message: out };
}

/**
 * After a rejected first push the branch exists on the remote but ours doesn't
 * track it: it tracks nothing, so there's nothing to pull from, or main, so the next
 * push would land there. Fetch it and track it.
 */
export async function trackRemoteBranch(root: string, remote: string, branch: string, opts: GitOptions = {}): Promise<boolean> {
  const tracking = `refs/remotes/${remote}/${branch}`;
  if ((await currentBranch(root, opts)) === branch && (await upstreamOf(root, opts)) === `${remote}/${branch}`) return true;
  const track = async () => (await runGit(root, ['branch', `--set-upstream-to=${tracking}`, branch], opts)).code === 0;
  const fetch = () => runGit(root, ['fetch', '--quiet', remote], { timeoutMs: 90_000, ...opts });
  const fetched = await fetch();
  if (await track()) return true;
  if (fetched.code !== 0) return false;
  // A single-branch clone only fetches the branch it was made from. Not just this one added:
  // once it's deleted on the remote, every fetch that asks for it by name fails.
  const key = `remote.${remote}.fetch`;
  const before = (await runGit(root, ['config', '--get-all', key], opts)).stdout.split('\n').filter(Boolean);
  if (before.some((r) => /^\+?refs\/heads\/\*:/.test(r))) return false;
  await runGit(root, ['remote', 'set-branches', remote, '*'], opts);
  await fetch();
  if (await track()) return true;
  await runGit(root, ['config', '--unset-all', key], opts);
  for (const r of before) await runGit(root, ['config', '--add', key, r], opts);
  return false;
}

/** Switch back to main (created from the remote's main if there's no local one). */
export async function switchToBase(root: string, base: TaskBase, opts: GitOptions = {}): Promise<BranchResult> {
  if (await getConflictState(root, opts)) return { kind: 'conflict' };
  const hasLocal = !!(await revParse(root, `refs/heads/${base.base}`, opts));
  const args = hasLocal ? [base.base] : ['--track', '-b', base.base, base.baseRef];
  const r = await checkout(root, args, opts);
  if (r.code !== 0) return failure(`${r.stdout}\n${r.stderr}`);
  return { kind: 'ok', branch: base.base };
}

/**
 * Delete a finished task branch (call after main has pulled the merge). It's
 * deleted only if it still points at the commit the pull request merged (a
 * squash merge leaves it "unmerged" for git) or its tip is part of HEAD, so
 * commits added after the merge are never lost. (`git branch -d` alone isn't
 * enough: it accepts any branch that is pushed to its upstream.)
 */
export async function deleteTaskBranch(root: string, branch: string, mergedSha?: string, opts: GitOptions = {}): Promise<boolean> {
  if ((await currentBranch(root, opts)) === branch) return false;
  const tip = await revParse(root, `refs/heads/${branch}`, opts);
  if (!tip) return false;
  const merged = (!!mergedSha && tip === mergedSha) || (await runGit(root, ['merge-base', '--is-ancestor', tip, 'HEAD'], opts)).code === 0;
  if (!merged) return false;
  return (await runGit(root, ['branch', '-D', branch], opts)).code === 0;
}
