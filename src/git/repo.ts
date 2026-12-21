// Pure git logic for PushPug. No `vscode` imports here so it can be tested
// against real temporary repositories and reused by the background worker.
import { EXIT_TIMEOUT, LOCAL_TIMEOUT_MS, git, runGit, splitZ, type GitOptions } from './exec';
import { fold, foldersOf, ignoresCase, isFinderFile, kindOnDisk, removeFinderFile, sameContent, untrackedAt, untrackedIn } from './localFiles';
import { getConflictState, stoppedOperation, topStash, unmergedFiles, type ConflictState } from './conflicts';

export interface Commit {
  sha: string;
  author: string;
  email: string;
  /** Unix time in seconds. */
  time: number;
  subject: string;
}

export type RepoState = 'upToDate' | 'behind' | 'conflict' | 'noUpstream' | 'detached' | 'error';

export type ErrorCode = 'auth' | 'network' | 'identity' | 'locked' | 'notRepo' | 'other';

export interface RepoSnapshot {
  root: string;
  branch: string | null;
  upstream: string | null;
  state: RepoState;
  ahead: number;
  behind: number;
  upstreamSha: string | null;
  /** Commits on the upstream that we don't have yet (newest first). */
  incoming: Commit[];
  /** Files changed by teammates that we are also changing. */
  overlap: string[];
  conflict: ConflictState | null;
  /** Detached because a rebase is waiting to be continued (no conflicts left). */
  rebasing?: boolean;
  /** Files with changes not committed yet (new ones included), on a branch without conflicts. */
  changed?: number;
  error?: { code: ErrorCode; message: string };
  checkedAt: number;
}

const FIELD = '\x1f';
const RECORD = '\x1e';
const LOG_FORMAT = `--format=%H${FIELD}%an${FIELD}%ae${FIELD}%at${FIELD}%s${RECORD}`;

export async function findRepoRoot(dir: string, opts?: GitOptions): Promise<string | null> {
  const r = await runGit(dir, ['rev-parse', '--show-toplevel'], opts);
  return r.code === 0 ? r.stdout.trim() : null;
}

export async function currentBranch(root: string, opts?: GitOptions): Promise<string | null> {
  // Not --short: that answers "heads/v1" when a tag is called v1 too.
  const r = await runGit(root, ['symbolic-ref', '-q', 'HEAD'], opts);
  return r.code === 0 ? r.stdout.trim().replace(/^refs\/heads\//, '') : null;
}

/** Full name of the branch we pull from, e.g. "refs/remotes/origin/main". */
async function upstreamRef(root: string, opts?: GitOptions): Promise<string | null> {
  const r = await runGit(root, ['rev-parse', '--symbolic-full-name', '@{u}'], opts);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

export async function upstreamOf(root: string, opts?: GitOptions): Promise<string | null> {
  return (await upstreamRef(root, opts))?.replace(/^refs\/(?:remotes|heads)\//, '') ?? null;
}

export async function remoteOfBranch(root: string, branch: string, opts?: GitOptions): Promise<string | null> {
  const r = await runGit(root, ['config', '--get', `branch.${branch}.remote`], opts);
  const remote = r.stdout.trim();
  return r.code === 0 && remote && remote !== '.' ? remote : null;
}

/** branch.<b>.remote (a real remote) and branch.<b>.merge are both set. */
async function upstreamConfigured(root: string, branch: string, opts?: GitOptions): Promise<boolean> {
  if (!(await remoteOfBranch(root, branch, opts))) return false;
  const r = await runGit(root, ['config', '--get', `branch.${branch}.merge`], opts);
  return r.code === 0 && r.stdout.trim().length > 0;
}

export async function revParse(root: string, ref: string, opts?: GitOptions): Promise<string | null> {
  const r = await runGit(root, ['rev-parse', '-q', '--verify', `${ref}^{commit}`], opts);
  return r.code === 0 ? r.stdout.trim() : null;
}

export function classifyError(stderr: string): ErrorCode {
  const s = stderr.toLowerCase();
  if (/authentication failed|could not read username|permission denied \(publickey|terminal prompts disabled|returned error: 40[13]|access denied/.test(s)) return 'auth';
  if (/could not resolve host|unable to access|connection timed out|network is unreachable|connection refused|operation timed out|failed to connect/.test(s)) return 'network';
  if (/please tell me who you are|empty ident|unable to auto-detect email/.test(s)) return 'identity';
  if (/index\.lock|another git process/.test(s)) return 'locked';
  if (/not a git repository/.test(s)) return 'notRepo';
  return 'other';
}

/** Why a git command failed; one that had to be killed was hanging on the network. */
export function failureCode(exitCode: number, output: string): ErrorCode {
  return exitCode === EXIT_TIMEOUT ? 'network' : classifyError(output);
}

function parseLog(out: string): Commit[] {
  return out
    .split(RECORD)
    .map((r) => r.replace(/^\s+/, ''))
    .filter((r) => r.length > 0)
    .map((r) => {
      const [sha, author, email, at, ...rest] = r.split(FIELD);
      return { sha, author, email, time: Number(at), subject: rest.join(FIELD).trim() };
    });
}

export async function commitsBetween(root: string, range: string, max = 50, opts?: GitOptions): Promise<Commit[]> {
  return parseLog(await git(root, ['log', '--no-show-signature', `--max-count=${max}`, LOG_FORMAT, range, '--'], opts));
}

/** Recent history of a ref, used for the team timeline. */
export async function recentCommits(root: string, ref: string, max = 20, opts?: GitOptions): Promise<Commit[]> {
  const r = await runGit(root, ['log', '--no-show-signature', `--max-count=${max}`, LOG_FORMAT, ref, '--'], opts);
  return r.code === 0 ? parseLog(r.stdout) : [];
}

/** Paths from `git status -z`: modified, staged, deleted, renamed and untracked. */
export async function workingTreeFiles(root: string, opts?: GitOptions): Promise<string[]> {
  const tokens = splitZ(await git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], opts));
  const files: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const xy = t.slice(0, 2);
    files.push(t.slice(3));
    // Renames and copies are followed by the original path.
    if (/[RC]/.test(xy)) i++;
  }
  return files;
}

/** Our side of the comparison: uncommitted, untracked and committed-but-not-pushed files. */
export async function myChangedFiles(root: string, opts?: GitOptions): Promise<string[]> {
  const set = new Set(await workingTreeFiles(root, opts));
  const r = await runGit(root, ['diff', '--name-only', '-z', '@{u}...HEAD'], opts);
  if (r.code === 0) for (const f of splitZ(r.stdout)) set.add(f);
  return [...set];
}

export async function theirChangedFiles(root: string, opts?: GitOptions): Promise<string[]> {
  const r = await runGit(root, ['diff', '--name-only', '-z', 'HEAD...@{u}'], opts);
  return r.code === 0 ? splitZ(r.stdout) : [];
}

export async function overlappingFiles(root: string, opts?: GitOptions): Promise<string[]> {
  const [mine, theirs] = await Promise.all([myChangedFiles(root, opts), theirChangedFiles(root, opts)]);
  const mineSet = new Set(mine);
  return theirs.filter((f) => mineSet.has(f)).sort();
}

/** Pass `branch` when the current one is already known. */
export async function fetchUpstream(root: string, opts?: GitOptions, branch?: string): Promise<{ ok: true } | { ok: false; code: ErrorCode; message: string }> {
  const current = branch ?? (await currentBranch(root, opts));
  const remote = current ? await remoteOfBranch(root, current, opts) : null;
  const fetch = (...flags: string[]) => runGit(root, ['fetch', '--quiet', ...flags, ...(remote ? [remote] : [])], { timeoutMs: 90_000, ...opts });
  let r = await fetch('--no-write-fetch-head');
  if (r.code !== 0 && /unknown option/.test(r.stderr)) r = await fetch(); // git before 2.29
  return r.code === 0 ? { ok: true } : { ok: false, code: failureCode(r.code, r.stderr), message: r.stderr.trim() };
}

export interface CheckOptions extends GitOptions {
  fetch?: boolean;
}

export async function checkRepo(root: string, opts: CheckOptions = {}): Promise<RepoSnapshot> {
  const snap: RepoSnapshot = {
    root,
    branch: null,
    upstream: null,
    state: 'upToDate',
    ahead: 0,
    behind: 0,
    upstreamSha: null,
    incoming: [],
    overlap: [],
    conflict: null,
    checkedAt: Date.now(),
  };
  try {
    snap.branch = await currentBranch(root, opts);
    snap.conflict = await getConflictState(root, opts);
    if (!snap.branch) {
      snap.state = snap.conflict ? 'conflict' : 'detached';
      if (!snap.conflict) snap.rebasing = (await stoppedOperation(root, opts)) === 'rebase';
      return snap;
    }
    if (!snap.conflict) snap.changed = (await workingTreeFiles(root, opts)).length;
    snap.upstream = await upstreamOf(root, opts);
    let fetched = false;
    if (!snap.upstream && opts.fetch && (await upstreamConfigured(root, snap.branch, opts))) {
      // Tracking is configured but the remote-tracking ref doesn't exist yet
      // (e.g. a clone of an empty repo before the first push): fetch, then look again.
      const f = await fetchUpstream(root, opts, snap.branch);
      fetched = true;
      if (!f.ok) snap.error = { code: f.code, message: f.message };
      snap.upstream = await upstreamOf(root, opts);
    }
    if (!snap.upstream) {
      snap.state = snap.conflict ? 'conflict' : 'noUpstream';
      return snap;
    }
    if (opts.fetch && !fetched) {
      const f = await fetchUpstream(root, opts, snap.branch);
      if (!f.ok) snap.error = { code: f.code, message: f.message };
      snap.upstream = await upstreamOf(root, opts);
      if (!snap.upstream) {
        // Deleted on the remote, e.g. after its pull request was merged (fetch.prune).
        snap.state = snap.conflict ? 'conflict' : 'noUpstream';
        return snap;
      }
    }
    snap.upstreamSha = await revParse(root, '@{u}', opts);
    // No commit of our own yet (a clone of an empty repo): everything upstream is incoming.
    const head = await revParse(root, 'HEAD', opts);
    const unborn = !head;
    if (unborn) snap.behind = Number(await git(root, ['rev-list', '--count', '@{u}'], opts)) || 0;
    else if (head !== snap.upstreamSha) {
      const counts = (await git(root, ['rev-list', '--left-right', '--count', 'HEAD...@{u}'], opts)).trim().split(/\s+/);
      snap.ahead = Number(counts[0]) || 0;
      snap.behind = Number(counts[1]) || 0;
    }
    if (snap.behind > 0) {
      snap.incoming = await commitsBetween(root, unborn ? '@{u}' : 'HEAD..@{u}', 50, opts);
      snap.overlap = await overlappingFiles(root, opts);
    }
    if (snap.conflict) snap.state = 'conflict';
    else if (snap.error) snap.state = 'error';
    else snap.state = snap.behind > 0 ? 'behind' : 'upToDate';
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    snap.state = 'error';
    snap.error = { code: classifyError(message), message };
  }
  return snap;
}

export type PullResult =
  /** `stashKept`: git couldn't put the uncommitted work back; it's in the top stash entry.
   *  `alreadyHere` (also after a conflict): new files that were on disk, untracked, with the same content. */
  | { kind: 'ok'; pulled: number; files: string[]; autostashed: boolean; stashKept?: boolean; alreadyHere?: string[] }
  | { kind: 'upToDate' }
  | { kind: 'mergeConflict'; files: string[]; mergeAutostash: boolean; alreadyHere?: string[] }
  | { kind: 'autostashConflict'; files: string[]; stashSha: string; alreadyHere?: string[] }
  | { kind: 'blocked'; conflict: ConflictState }
  | { kind: 'noUpstream' }
  | { kind: 'detached' }
  | { kind: 'untrackedInTheWay'; files: string[] }
  /** `git rm --cached`, not committed and not ignored: git can't set the uncommitted work aside. */
  | { kind: 'untrackedByYou'; files: string[] }
  /** The merge would have names that differ only in case (`É` and `é`): this disk has room for one. */
  | { kind: 'nameClash'; files: string[] }
  | { kind: 'error'; code: ErrorCode; message: string };

function filesFromOverwriteError(stderr: string): string[] {
  // "error: The following untracked working tree files would be overwritten by merge:\n\tfile\nPlease move..."
  const m = stderr.match(/would be overwritten by merge:\n([\s\S]*?)\n(?:Please|Aborting)/);
  return m ? m[1].split('\n').map((s) => s.trim()).filter(Boolean) : [];
}

/**
 * The tree merging `ref` would give. `merge-tree` does the whole merge without touching
 * anything; null on git before 2.38, which doesn't have it, or when it can't tell.
 */
async function mergedTree(root: string, ref: string, opts?: GitOptions): Promise<string | null> {
  const merged = await runGit(root, ['merge-tree', '--write-tree', '--no-messages', 'HEAD', ref], { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  const tree = merged.stdout.split('\n')[0].trim();
  return merged.code <= 1 && /^[0-9a-f]{40,64}$/.test(tree) ? tree : null; // 1: there will be conflicts
}

/** Names in `tree` that a disk ignoring case can't tell apart, folders included: `É/y` and `é` give É and é. */
async function sameNameInAnotherCase(root: string, tree: string, opts?: GitOptions): Promise<Set<string>> {
  const first = new Map<string, string>();
  const clash = new Set<string>();
  for (const file of splitZ((await runGit(root, ['ls-tree', '-r', '-z', '--name-only', tree], opts)).stdout)) {
    for (const p of [...foldersOf(file), file]) {
      const seen = first.get(fold(p));
      if (seen === undefined) first.set(fold(p), p);
      else if (seen !== p) clash.add(seen).add(p);
    }
  }
  return clash;
}

/** Names the merge would bring in that clash on this disk; a clash already in HEAD is not new. */
async function newNameClashes(root: string, tree: string | null, opts?: GitOptions): Promise<string[]> {
  if (!tree || !(await ignoresCase(root, opts))) return [];
  const merged = await sameNameInAnotherCase(root, tree, opts);
  if (!merged.size) return [];
  const here = await sameNameInAnotherCase(root, 'HEAD', opts);
  const clash = [...merged].filter((f) => !here.has(f));
  // `A/x` and `a/x` clash because `A` and `a` do: name only the folders.
  return clash.filter((f) => !foldersOf(f).some((d) => clash.includes(d))).sort();
}

/**
 * Files that merging `ref` would create, and the tree to find them in. With the merged
 * tree it also knows about renames; without, it's the files the team added.
 */
async function filesMergeCreates(root: string, ref: string, merged: string | null, opts?: GitOptions): Promise<{ files: string[]; tree: string }> {
  const diff = await runGit(root, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=A', ...(merged ? ['HEAD', merged] : [`HEAD...${ref}`]), '--'], opts);
  // No commit of our own yet, or unrelated histories: git decides.
  return { files: diff.code === 0 ? splitZ(diff.stdout) : [], tree: merged ?? ref };
}

/**
 * Our untracked files that merging `ref` would replace. Git stops for the ones it
 * would show as new, but silently overwrites ignored ones (a local config.json), and
 * autostash deletes what took the place of a tracked file or folder.
 * `finder`: .DS_Store files in the way, which can go. `same`: ours has the same content.
 */
async function untrackedInTheWay(root: string, ref: string, merged: string | null, opts?: GitOptions): Promise<{ files: string[]; finder: string[]; same: string[] }> {
  const { files, tree } = await filesMergeCreates(root, ref, merged, opts);
  const changed = async (...args: string[]) => splitZ((await runGit(root, ['diff', '--name-only', '-z', '--no-renames', ...args, 'HEAD', '--'], opts)).stdout);
  const gone = await changed('--diff-filter=D');
  // Staged as a new file, then replaced by a folder: autostash stops halfway and leaves its stash for the next commit.
  const stagedNew = await changed('--cached', '--diff-filter=A');
  const stagedOnly = stagedNew.filter((f) => kindOnDisk(root, f) === 'folder');
  // Autostash brings the first ones back for a moment. (Still there as a file: see stagedDeletions.)
  const replaced = await untrackedAt(root, [...gone.filter((f) => kindOnDisk(root, f) !== 'file'), ...stagedOnly], opts);
  const found = await untrackedAt(root, files, opts);
  const same = await sameContent(root, tree, found, opts);
  const inTheWay = new Set([...replaced, ...(await trackedInPlaceOfFolder(root, stagedNew, opts))]);
  const finder = found.filter(isFinderFile);
  // Folders where the merge, or autostash for a moment, puts a file.
  const emptyFolders = [...files.filter((f) => !found.includes(f)), ...gone, ...stagedOnly].filter((f) => kindOnDisk(root, f) === 'folder');
  finder.push(...(await untrackedIn(root, emptyFolders, opts)).filter(isFinderFile));
  for (const f of found) {
    if (same.has(f) || finder.includes(f) || (await isSubmoduleOf(root, tree, f, opts))) continue;
    inTheWay.add(f);
  }
  return { files: [...inTheWay].sort(), finder, same: [...same].filter((f) => !isFinderFile(f)) };
}

/**
 * Tracked files that sit where the folder of a staged file was, e.g. `LIB` and a staged `lib/x`
 * that is no longer on disk. Only on a disk that ignores case: git knows both, the disk has room
 * for one, and autostash would bring back the wrong one.
 */
async function trackedInPlaceOfFolder(root: string, staged: string[], opts?: GitOptions): Promise<string[]> {
  const folders = staged.flatMap(foldersOf);
  const replaced = new Set(folders.filter((f) => kindOnDisk(root, f) === 'file').map(fold));
  if (!replaced.size || !(await ignoresCase(root, opts))) return [];
  return splitZ((await runGit(root, ['ls-files', '-z'], opts)).stdout).filter((f) => replaced.has(fold(f)));
}

/** A submodule's folder that git left behind when switching branches; merging doesn't touch what's in it. */
async function isSubmoduleOf(root: string, tree: string, file: string, opts?: GitOptions): Promise<boolean> {
  if (!kindOnDisk(root, `${file}/.git`)) return false;
  return (await runGit(root, ['--literal-pathspecs', 'ls-tree', tree, '--', file], opts)).stdout.startsWith('160000 ');
}

/** Staged deletions, not committed yet: `onDisk` the ones kept on disk (`git rm --cached`), `gone` the deleted ones. */
async function stagedDeletions(root: string, opts?: GitOptions): Promise<{ onDisk: string[]; gone: string[] }> {
  const r = await runGit(root, ['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=D'], opts);
  const files = splitZ(r.stdout);
  return { onDisk: files.filter((f) => kindOnDisk(root, f) === 'file'), gone: files.filter((f) => !kindOnDisk(root, f)) };
}

/** Autostash puts files back without what was staged: a staged deletion (or the old name of a rename) comes back as an unstaged one. */
async function keepDeleted(root: string, files: string[], opts: GitOptions): Promise<void> {
  if (!files.length) return;
  const unmerged = new Set(await unmergedFiles(root, opts));
  const settled = files.filter((f) => !unmerged.has(f) && !kindOnDisk(root, f));
  if (settled.length) await runGit(root, ['--literal-pathspecs', 'rm', '-q', '--cached', '--ignore-unmatch', '--', ...settled], opts);
}

/** Autostash puts files back without what was staged, so files the user stopped tracking would be tracked again. */
async function keepUntracked(root: string, files: string[], before: string, opts: GitOptions): Promise<void> {
  if (!files.length) return;
  const unmerged = new Set(await unmergedFiles(root, opts));
  const settled = files.filter((f) => !unmerged.has(f));
  // The team deleted it: theirs goes, the user's own copy on disk stays.
  const gone = settled.filter((f) => !kindOnDisk(root, f));
  if (gone.length) await runGit(root, ['--literal-pathspecs', 'checkout', before, '--', ...gone], opts);
  if (settled.length) await runGit(root, ['--literal-pathspecs', 'rm', '-q', '-f', '--cached', '--ignore-unmatch', '--', ...settled], opts);
}

/**
 * "Pull in teammates' code": fetch, then `git pull --no-rebase --autostash --no-edit`
 * of what was fetched (so it can be looked at in between). Uncommitted work is stashed by git and re-applied afterwards, so it can't
 * be lost; on conflict it stays in the stash until the user resolves it.
 */
export async function pull(root: string, opts: GitOptions = {}): Promise<PullResult> {
  return mergeWith(root, null, opts);
}

/**
 * Merge another ref (e.g. `origin/main`) into the current branch the same way
 * `pull` does: uncommitted work is autostashed and conflicts are reported.
 */
export async function mergeRef(root: string, ref: string, opts: GitOptions = {}): Promise<PullResult> {
  return mergeWith(root, ref, opts);
}

/** `other`: the ref to merge, or null for a pull from the branch's upstream. */
async function mergeWith(root: string, other: string | null, opts: GitOptions): Promise<PullResult> {
  const existing = await getConflictState(root, opts);
  if (existing) return { kind: 'blocked', conflict: existing };
  const branch = await currentBranch(root, opts);
  if (!branch) return { kind: 'detached' };
  const ref = other ?? (await upstreamRef(root, opts));
  if (!ref) return { kind: 'noUpstream' };
  if (!other && ref.startsWith('refs/remotes/')) {
    const f = await fetchUpstream(root, opts, branch);
    if (!f.ok) return { kind: 'error', code: f.code, message: f.message };
    if (!(await revParse(root, ref, opts))) return { kind: 'noUpstream' }; // deleted on the remote (fetch.prune)
  }
  if ((await runGit(root, ['merge-base', '--is-ancestor', ref, 'HEAD'], opts)).code === 0) return { kind: 'upToDate' };
  const merged = await mergedTree(root, ref, opts);
  const clash = await newNameClashes(root, merged, opts);
  if (clash.length) return { kind: 'nameClash', files: clash };
  const inTheWay = await untrackedInTheWay(root, ref, merged, opts);
  if (inTheWay.files.length) return { kind: 'untrackedInTheWay', files: inTheWay.files };
  const deleted = await stagedDeletions(root, opts);
  const untrackedHere = deleted.onDisk;
  if (untrackedHere.length) {
    // Git's autostash fails on these and would spring the old stash on the user at their next commit.
    const ignored = new Set(splitZ((await runGit(root, ['check-ignore', '-z', '--stdin'], { ...opts, input: untrackedHere.join('\0') + '\0' })).stdout));
    // After a rename by case only (readme.md to README.md) the old name is still "on disk", and tracked.
    const exposed = await untrackedAt(root, untrackedHere.filter((f) => !ignored.has(f)), opts);
    if (exposed.length) return { kind: 'untrackedByYou', files: exposed };
  }
  for (const f of inTheWay.finder) removeFinderFile(root, f);
  const before = await revParse(root, 'HEAD', opts);
  const hadLocalChanges = (await workingTreeFiles(root, opts)).length > 0;
  const stashBefore = (await topStash(root, opts))?.sha;
  // "Fast-forward only" settings would refuse as soon as both sides have commits; other choices are respected.
  const mergeFf = (await runGit(root, ['config', '--get', 'merge.ff'], opts)).stdout.trim();
  const mergeOptions = (await runGit(root, ['config', '--get', `branch.${branch}.mergeOptions`], opts)).stdout;
  const ff = mergeFf === 'only' || /--ff-only\b/.test(mergeOptions) ? ['--ff'] : [];
  // "." pulls from this repo itself, i.e. what was just fetched and checked.
  const args = other ? ['merge', ...ff, '--autostash', '--no-edit', ref] : ['-c', 'protocol.file.allow=always', 'pull', ...ff, '--no-rebase', '--autostash', '--no-edit', '.', ref];
  const r = await runGit(root, args, { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  const result = await interpretMergeOutcome(root, r.code, `${r.stdout}\n${r.stderr}`, { before, theirs: ref, hadLocalChanges, stashBefore }, opts);
  if (before && (result.kind === 'ok' || result.kind === 'autostashConflict')) {
    await keepUntracked(root, untrackedHere, before, opts);
    await keepDeleted(root, deleted.gone, opts);
  }
  const tookOver = result.kind === 'ok' || result.kind === 'mergeConflict' || result.kind === 'autostashConflict';
  return tookOver && inTheWay.same.length ? { ...result, alreadyHere: inTheWay.same } : result;
}

interface MergeContext {
  /** HEAD before the merge. */
  before: string | null;
  /** The commit or ref being merged. */
  theirs: string;
  hadLocalChanges: boolean;
  /** Top stash entry before the merge. */
  stashBefore?: string;
}

async function interpretMergeOutcome(root: string, code: number, output: string, ctx: MergeContext, opts: GitOptions): Promise<PullResult> {
  const { before, hadLocalChanges } = ctx;
  const conflict = await getConflictState(root, opts);
  // Everything merged but not committed: a hook, a missing name… refused the commit.
  const refused = conflict?.kind === 'merge' && !conflict.files.length && code !== 0;
  if (conflict?.kind === 'merge' && !refused) {
    return { kind: 'mergeConflict', files: conflict.files, mergeAutostash: !!conflict.mergeAutostash };
  }
  if (conflict?.kind === 'autostash') {
    return { kind: 'autostashConflict', files: conflict.files, stashSha: conflict.stashSha! };
  }
  if (conflict && !refused) return { kind: 'blocked', conflict };
  if (code !== 0) {
    const untracked = filesFromOverwriteError(output);
    if (untracked.length && /untracked working tree files/.test(output)) return { kind: 'untrackedInTheWay', files: untracked };
    return { kind: 'error', code: classifyError(output), message: output.trim() };
  }
  const after = await revParse(root, 'HEAD', opts);
  if (!before && after) {
    // First pull into a clone of an empty repo: every commit and file is new.
    const pulled = Number((await git(root, ['rev-list', '--count', after], opts)).trim()) || 0;
    const files = splitZ(await git(root, ['ls-tree', '-r', '--name-only', '-z', after], opts));
    return { kind: 'ok', pulled, files, autostashed: hadLocalChanges };
  }
  if (!before || before === after) return { kind: 'upToDate' };
  // The team's commits; not the merge commit itself.
  const pulled = Number((await git(root, ['rev-list', '--count', ctx.theirs, `^${before}`], opts)).trim()) || 0;
  const files = splitZ(await git(root, ['diff', '--name-only', '-z', before, after!], opts));
  const stash = await topStash(root, opts);
  const stashKept = stash?.subject === 'autostash' && stash.sha !== ctx.stashBefore;
  return { kind: 'ok', pulled, files, autostashed: hadLocalChanges, ...(stashKept ? { stashKept } : {}) };
}

/**
 * After an autostash conflict, once every file is staged (no unmerged
 * entries left) the stash entry is redundant: drop it — but only if the top
 * stash is still the "autostash" entry, and the one we expect when known.
 * "No conflicts left" is also what a `git reset --hard` looks like, so the
 * entry is dropped only when the working copy still carries all of the stashed
 * work (every file differs from HEAD, or HEAD has the same content already);
 * otherwise, e.g. after picking a teammate's version, it is kept.
 */
export async function dropAutostashIfResolved(root: string, expectedSha?: string, opts?: GitOptions): Promise<boolean> {
  if ((await unmergedFiles(root, opts)).length > 0) return false;
  if (await revParse(root, 'MERGE_HEAD', opts)) return false;
  const stash = await topStash(root, opts);
  if (!stash || stash.subject !== 'autostash') return false;
  if (expectedSha && stash.sha !== expectedSha) return false;
  if (!(await stashWorkStillPresent(root, stash.sha, opts))) return false;
  const r = await runGit(root, ['stash', 'drop', '--quiet', 'stash@{0}'], opts);
  return r.code === 0;
}

/** Is none of the stashed work missing from the working copy? When unsure: no. */
async function stashWorkStillPresent(root: string, stashSha: string, opts?: GitOptions): Promise<boolean> {
  const stashed = await runGit(root, ['diff', '--name-only', '-z', '--no-renames', `${stashSha}^1`, stashSha], opts);
  const changed = await runGit(root, ['diff', '--name-only', '-z', '--no-renames', 'HEAD', '--'], opts);
  const notInHead = await runGit(root, ['diff', '--name-only', '-z', '--no-renames', 'HEAD', stashSha, '--'], opts);
  if (stashed.code !== 0 || changed.code !== 0 || notInHead.code !== 0) return false;
  const changedSet = new Set(splitZ(changed.stdout));
  const needed = new Set(splitZ(notInHead.stdout));
  return splitZ(stashed.stdout).every((f) => changedSet.has(f) || !needed.has(f));
}

/** Commit a merge whose conflicts are all resolved and staged. */
export async function finishMerge(root: string, opts: GitOptions = {}): Promise<PullResult> {
  const conflict = await getConflictState(root, opts);
  if (!conflict || conflict.kind !== 'merge') return { kind: 'upToDate' };
  if (conflict.files.length > 0) return { kind: 'blocked', conflict };
  const before = await revParse(root, 'HEAD', opts);
  const theirs = (await revParse(root, 'MERGE_HEAD', opts)) ?? 'HEAD';
  const stashBefore = (await topStash(root, opts))?.sha;
  // Git re-applies the uncommitted work after the commit; its index (^2) lacks the files the user stopped tracking.
  const stash = await revParse(root, 'MERGE_AUTOSTASH', opts);
  const untracked = stash ? splitZ((await runGit(root, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=D', `${stash}^1`, `${stash}^2`], opts)).stdout) : [];
  const onDisk = stash && untracked.length ? new Set(splitZ((await runGit(root, ['ls-tree', '-r', '-z', '--name-only', stash], opts)).stdout)) : new Set<string>();
  const r = await runGit(root, ['commit', '--no-edit'], { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  const result = await interpretMergeOutcome(root, r.code, `${r.stdout}\n${r.stderr}`, { before, theirs, hadLocalChanges: !!stash, stashBefore }, opts);
  if (before && (result.kind === 'ok' || result.kind === 'autostashConflict')) {
    await keepUntracked(root, untracked.filter((f) => onDisk.has(f)), before, opts);
    await keepDeleted(root, untracked.filter((f) => !onDisk.has(f)), opts);
  }
  return result;
}

/** Branches + tags the remote advertises on every fetch (approximated from local remote-tracking refs). */
export async function countRemoteRefs(root: string, opts?: GitOptions): Promise<number> {
  const r = await runGit(root, ['for-each-ref', '--format=x', 'refs/remotes', 'refs/tags'], opts);
  return r.code === 0 ? r.stdout.split('\n').filter(Boolean).length : 1;
}

/** URL of the remote the current branch tracks. */
export async function upstreamRemoteUrl(root: string, opts?: GitOptions): Promise<string | null> {
  const branch = await currentBranch(root, opts);
  const remote = branch ? await remoteOfBranch(root, branch, opts) : null;
  if (!remote) return null;
  const r = await runGit(root, ['remote', 'get-url', remote], opts);
  return r.code === 0 ? r.stdout.trim() : null;
}
