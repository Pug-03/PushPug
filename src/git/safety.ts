// Safety nets around pull and push. No `vscode` import; tested against real repos.
//   - undo the last pull-merge for 10 minutes, uncommitted work included
//   - cancel a pull that stopped at a conflict
//   - push only after checking the remote, and explain a rejected push
import { createHash } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL_TIMEOUT_MS, git, runGit, splitZ, type GitOptions } from './exec';
import { defaultBranch, isProtectedRejection, isRejected } from './branches';
import { isFinderFile, isHashable, kindOnDisk, sameContent, untrackedAt } from './localFiles';
import { currentBranch, fetchUpstream, revParse, commitsBetween, upstreamOf, remoteOfBranch, type Commit } from './repo';
import { getConflictState } from './conflicts';

export const UNDO_WINDOW_MS = 10 * 60_000;

/**
 * Everything about the working copy that a later edit would change: HEAD,
 * staged and unstaged changes, and untracked files (names and contents).
 * Throws when that can't be read completely: "don't know" must not look like "clean".
 */
export async function fingerprint(root: string, opts: GitOptions = {}): Promise<string> {
  const h = createHash('sha1');
  h.update((await revParse(root, 'HEAD', opts)) ?? 'none');
  const stash = (await git(root, ['stash', 'create'], opts)).trim();
  if (stash) {
    h.update((await runGit(root, ['rev-parse', `${stash}^{tree}`, `${stash}^2^{tree}`], opts)).stdout);
  } else {
    h.update('clean');
  }
  const untracked = splitZ(await git(root, ['ls-files', '-o', '--exclude-standard', '-z'], opts));
  if (untracked.length) {
    h.update(untracked.join('\0'));
    // Paths go through stdin: tens of thousands of names on the command line fail with E2BIG.
    // (What --stdin-paths can't read, e.g. a link or a name containing a newline, only counts by name.)
    const paths = untracked.filter((p) => isHashable(root, p));
    if (paths.length) {
      const hashed = await runGit(root, ['hash-object', '--stdin-paths'], { ...opts, input: paths.join('\n') + '\n' });
      h.update(`${hashed.code}\0${hashed.stdout}`);
    }
  }
  return h.digest('hex');
}

export interface UndoRecord {
  root: string;
  /** The branch that was merged into. */
  branch: string;
  /** HEAD before the pull. */
  preHead: string;
  /** `git stash create` of the uncommitted work before the pull (null = it was clean). */
  preStash: string | null;
  /** HEAD right after the merge. */
  postHead: string;
  /** Fingerprint right after the merge; any later edit changes it. */
  postFingerprint: string;
  /** What was still on disk right after the merge where it removed files (see `leftovers`). */
  leftovers: string;
  /** Files the merge added that were on disk before, untracked, with the same content. */
  alreadyHere?: string[];
  /** Tracked files deleted from disk. The stash doesn't always record that (a folder in their place, a staged new file). */
  goneFromDisk?: string[];
  at: number;
}

export type BeforePull = Pick<UndoRecord, 'branch' | 'preHead' | 'preStash' | 'alreadyHere' | 'goneFromDisk'>;

/** Call just before pulling: remembers HEAD and the uncommitted work without touching it. */
export async function captureBeforePull(root: string, opts: GitOptions = {}): Promise<BeforePull | null> {
  const branch = await currentBranch(root, opts);
  const preHead = await revParse(root, 'HEAD', opts);
  if (!branch || !preHead) return null;
  const created = await runGit(root, ['stash', 'create'], opts);
  if (created.code !== 0) return null; // the uncommitted work can't be kept, so no undo
  const stash = created.stdout.trim();
  // Keep the object reachable so nothing prunes it during the undo window;
  // a clean working copy needs nothing, so drop any ref from an earlier pull.
  if (stash) await runGit(root, ['update-ref', 'refs/pushpug/undo-stash', stash], opts);
  else await runGit(root, ['update-ref', '-d', 'refs/pushpug/undo-stash'], opts);
  const gone = stash ? splitZ((await runGit(root, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=D'], opts)).stdout) : [];
  return { branch, preHead, preStash: stash || null, ...(gone.length ? { goneFromDisk: gone } : {}) };
}

/**
 * Untracked files, with their contents, at paths the merge removed: a copy the user
 * stopped tracking, a submodule's folder… Undo puts the old files back there.
 */
async function leftovers(root: string, preHead: string, postHead: string, opts: GitOptions): Promise<string> {
  const removed = splitZ(await git(root, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=D', preHead, postHead, '--'], opts));
  const there = (await untrackedAt(root, removed, opts)).filter((f) => !isFinderFile(f));
  const readable = there.filter((f) => isHashable(root, f));
  const hashes = readable.length ? await git(root, ['hash-object', '--stdin-paths'], { ...opts, input: readable.join('\n') + '\n' }) : '';
  return JSON.stringify([there, hashes]);
}

/** Call right after a successful pull. */
export async function finishUndoRecord(root: string, before: BeforePull, now = Date.now(), opts: GitOptions = {}): Promise<UndoRecord | null> {
  const postHead = await revParse(root, 'HEAD', opts);
  if (!postHead || postHead === before.preHead) return null;
  return { root, ...before, postHead, postFingerprint: await fingerprint(root, opts), leftovers: await leftovers(root, before.preHead, postHead, opts), at: now };
}

export type UndoResult =
  | { kind: 'ok' }
  | { kind: 'expired' }
  | { kind: 'committed' } // HEAD moved on since the merge
  | { kind: 'changed' } // files edited / staged since the merge
  | { kind: 'otherBranch'; branch: string } // the merge was on `branch`, which isn't checked out
  | { kind: 'error'; message: string };

/** Can this merge still be undone? (Same checks undo makes, without changing anything.) */
export async function canUndo(rec: UndoRecord, now = Date.now(), opts: GitOptions = {}): Promise<UndoResult> {
  if (now - rec.at > UNDO_WINDOW_MS) return { kind: 'expired' };
  if ((await currentBranch(rec.root, opts)) !== rec.branch) return { kind: 'otherBranch', branch: rec.branch };
  const head = await revParse(rec.root, 'HEAD', opts);
  if (head !== rec.postHead) return { kind: 'committed' };
  try {
    if ((await fingerprint(rec.root, opts)) !== rec.postFingerprint) return { kind: 'changed' };
    // Files the merge removed come back: not over an ignored one made or edited since (the fingerprint skips those).
    if ((await leftovers(rec.root, rec.preHead, rec.postHead, opts)) !== rec.leftovers) return { kind: 'changed' };
    // Edits hidden with `git update-index --assume-unchanged` (a lower-case letter here): only a reset would replace them.
    const hidden = splitZ(await git(rec.root, ['ls-files', '-v', '-z'], opts)).filter((l) => /^[a-z] /.test(l)).map((l) => l.slice(2));
    const onDisk = hidden.filter((f) => existsSync(join(rec.root, f)));
    if (onDisk.length && (await sameContent(rec.root, '', onDisk, opts)).size < onDisk.length) return { kind: 'changed' };
  } catch {
    return { kind: 'changed' };
  }
  return { kind: 'ok' };
}

/**
 * Put the repo back exactly as it was before the pull: HEAD, staged changes
 * and unstaged changes. Refuses if anything happened after the merge.
 */
export async function undoMerge(rec: UndoRecord, now = Date.now(), opts: GitOptions = {}): Promise<UndoResult> {
  const check = await canUndo(rec, now, opts);
  if (check.kind !== 'ok') return check;
  const reset = await runGit(rec.root, ['reset', '--hard', rec.preHead], { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  if (reset.code !== 0) return { kind: 'error', message: reset.stderr.trim() };
  // The merge made these tracked, so the reset removed them: put the user's own copies back.
  if (rec.alreadyHere?.length) await runGit(rec.root, ['--literal-pathspecs', 'restore', `--source=${rec.postHead}`, '--worktree', '--', ...rec.alreadyHere], opts);
  return putWorkBack(rec, opts);
}

/** Right after `reset --hard` to the HEAD from before the pull: the uncommitted work from then, staged and unstaged. */
async function putWorkBack(rec: Pick<UndoRecord, 'root' | 'preStash' | 'goneFromDisk'>, opts: GitOptions): Promise<{ kind: 'ok' } | { kind: 'error'; message: string }> {
  if (rec.preStash) {
    const local = { timeoutMs: LOCAL_TIMEOUT_MS, ...opts };
    let apply = await runGit(rec.root, ['stash', 'apply', '--index', rec.preStash], local);
    // `--index` stops, changing nothing, when a staged file and a file on disk can't both be there
    // (a staged `lib/x`, a file `lib`): then put each file back from the stash, without merging.
    if (apply.code !== 0) apply = await putBack(rec, rec.preStash, local);
    if (apply.code !== 0) return { kind: 'error', message: apply.stderr.trim() || apply.stdout.trim() };
    // Git brought these back from what it has; on disk they were gone.
    const back = (rec.goneFromDisk ?? []).filter((f) => kindOnDisk(rec.root, f) === 'file');
    const fromGit = new Set([...(await sameContent(rec.root, '', back, opts)), ...(await sameContent(rec.root, 'HEAD', back, opts))]);
    for (const f of fromGit) rmSync(join(rec.root, f), { force: true });
  }
  await runGit(rec.root, ['update-ref', '-d', 'refs/pushpug/undo-stash'], opts);
  return { kind: 'ok' };
}

/** Right after `reset --hard` to the stash's base: its files on disk (not the ones that were gone), then what was staged. */
async function putBack(rec: Pick<UndoRecord, 'root' | 'goneFromDisk'>, stash: string, opts: GitOptions) {
  const gone = new Set(rec.goneFromDisk);
  const changed = splitZ(await git(rec.root, ['diff', '--name-only', '-z', '--no-renames', 'HEAD', stash, '--'], opts)).filter((f) => !gone.has(f));
  if (changed.length) {
    const r = await runGit(rec.root, ['--literal-pathspecs', 'restore', `--source=${stash}`, '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opts, input: changed.join('\0') + '\0' });
    if (r.code !== 0) return r;
  }
  return runGit(rec.root, ['read-tree', `${stash}^2`], opts);
}

// ---------- cancel a pull that stopped at a conflict ----------

/** A pull that stopped at a conflict, remembered so that it can be cancelled. */
export interface CancelRecord extends BeforePull {
  root: string;
  /** HEAD at the conflict: the one from before the pull, or the merge commit when the uncommitted work clashed. */
  head: string;
  /** The commit that was merged: files the merge took over unchanged (`alreadyHere`) come from it. */
  theirs: string;
  /** The autostash entry git left in the stash list (an autostash conflict). */
  stashSha: string | null;
  /** The files with conflicts when the pull stopped. */
  files: string[];
  /** Index entries and file contents that differ from HEAD (see `workState`). */
  state: Record<string, string>;
}

/**
 * Every path whose index entry or file on disk differs from HEAD, plus `also`: its index entries
 * (all stages) and a hash of what's on disk. Two of these differ wherever anything was edited.
 */
async function workState(root: string, also: string[], opts: GitOptions): Promise<Record<string, string>> {
  const lists = await Promise.all([
    runGit(root, ['diff', '--name-only', '-z', '--no-renames', 'HEAD', '--'], opts),
    runGit(root, ['diff', '--cached', '--name-only', '-z', '--no-renames', 'HEAD', '--'], opts),
    runGit(root, ['ls-files', '-o', '--exclude-standard', '-z'], opts),
  ]);
  if (lists.some((r) => r.code !== 0)) throw new Error(lists.find((r) => r.code !== 0)!.stderr);
  const paths = [...new Set([...lists.flatMap((r) => splitZ(r.stdout)), ...also])].sort();
  const state: Record<string, string> = {};
  if (!paths.length) return state;
  // ls-files can't read paths from stdin, and tens of thousands of them on the command line fail: read the whole index.
  const index = await runGit(root, ['ls-files', '-s', '-z'], opts);
  if (index.code !== 0) throw new Error(index.stderr);
  const wanted = new Set(paths);
  for (const line of splitZ(index.stdout)) {
    const tab = line.indexOf('\t');
    const path = line.slice(tab + 1);
    if (wanted.has(path)) state[path] = (state[path] ?? '') + line.slice(0, tab) + ';';
  }
  const readable = paths.filter((p) => kindOnDisk(root, p) === 'file' && isHashable(root, p));
  const hashes = readable.length ? splitZ((await git(root, ['hash-object', '--stdin-paths'], { ...opts, input: readable.join('\n') + '\n' })).replace(/\n/g, '\0')) : [];
  const hashOf = new Map(readable.map((p, i) => [p, hashes[i]]));
  for (const p of paths) state[p] = `${state[p] ?? ''}|${hashOf.get(p) ?? kindOnDisk(root, p) ?? 'none'}`;
  return state;
}

/** Call when a pull stopped at a conflict. `theirs`: what was merged. */
export async function captureConflict(root: string, before: BeforePull, theirs: string, opts: GitOptions = {}): Promise<CancelRecord | null> {
  const conflict = await getConflictState(root, opts);
  if (!conflict || (conflict.kind !== 'merge' && conflict.kind !== 'autostash')) return null;
  const head = await revParse(root, 'HEAD', opts);
  const merged = conflict.kind === 'merge' ? await revParse(root, 'MERGE_HEAD', opts) : await revParse(root, theirs, opts);
  if (!head || !merged) return null;
  try {
    return { root, ...before, head, theirs: merged, stashSha: conflict.stashSha ?? null, files: conflict.files, state: await workState(root, conflict.files, opts) };
  } catch {
    return null;
  }
}

export type CancelResult =
  | { kind: 'ok' }
  /** The conflict isn't there any more: finished, or cancelled some other way. */
  | { kind: 'gone' }
  /** Only conflicted files were edited since: cancelling throws those edits away, so ask first. */
  | { kind: 'edited'; files: string[] }
  /** Other files were edited since: cancelling would lose that work. Nothing was changed. */
  | { kind: 'changed' }
  | { kind: 'otherBranch'; branch: string }
  | { kind: 'error'; message: string };

/** Put the repo back as it was before the pull that conflicted, uncommitted work included. */
export async function cancelPull(rec: CancelRecord, { discardEdits = false, ...opts }: GitOptions & { discardEdits?: boolean } = {}): Promise<CancelResult> {
  const conflict = await getConflictState(rec.root, opts);
  const head = await revParse(rec.root, 'HEAD', opts);
  const sameConflict =
    !!conflict &&
    head === rec.head &&
    (conflict.kind === 'merge' ? (await revParse(rec.root, 'MERGE_HEAD', opts)) === rec.theirs : conflict.kind === 'autostash' && conflict.stashSha === rec.stashSha);
  if (!sameConflict) return { kind: 'gone' };
  const branch = await currentBranch(rec.root, opts);
  if (branch !== rec.branch) return { kind: 'otherBranch', branch: rec.branch };
  let edited: string[];
  try {
    const now = await workState(rec.root, Object.keys(rec.state), opts);
    edited = [...new Set([...Object.keys(now), ...Object.keys(rec.state)])].filter((p) => now[p] !== rec.state[p]).sort();
  } catch {
    return { kind: 'changed' };
  }
  const conflicted = new Set(rec.files);
  if (edited.some((f) => !conflicted.has(f))) return { kind: 'changed' };
  if (edited.length && !discardEdits) return { kind: 'edited', files: edited };
  const autostash = conflict!.kind === 'merge' ? await revParse(rec.root, 'MERGE_AUTOSTASH', opts) : rec.stashSha;
  const reset = await runGit(rec.root, ['reset', '--hard', rec.preHead], { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  if (reset.code !== 0) return { kind: 'error', message: reset.stderr.trim() };
  if (rec.alreadyHere?.length) await runGit(rec.root, ['--literal-pathspecs', 'restore', `--source=${rec.theirs}`, '--worktree', '--', ...rec.alreadyHere], opts);
  const back = await putWorkBack(rec, opts);
  if (back.kind !== 'ok') return back;
  // The same work as the one just put back: git's own copy (in the stash list, or saved there by the reset) goes.
  if (autostash) await dropStash(rec.root, autostash, opts);
  return { kind: 'ok' };
}

async function dropStash(root: string, sha: string, opts: GitOptions): Promise<void> {
  const list = splitZ((await runGit(root, ['stash', 'list', '-z', '--format=%H'], opts)).stdout);
  const at = list.indexOf(sha);
  if (at >= 0) await runGit(root, ['stash', 'drop', '--quiet', `stash@{${at}}`], opts);
}

// ---------- push ----------

export type PushResult =
  | { kind: 'ok'; pushed: number }
  | { kind: 'nothing' }
  | { kind: 'behind'; behind: number; incoming: Commit[] }
  | { kind: 'rejected'; message: string }
  /** The branch only accepts pull requests (GitHub branch protection / rulesets). */
  | { kind: 'protected'; message: string }
  /** `branch` is connected to the team's main branch (`upstream`): pushing would skip the review. */
  | { kind: 'otherBranch'; branch: string; upstream: string }
  | { kind: 'noUpstream' }
  | { kind: 'detached' }
  | { kind: 'error'; message: string };

/**
 * Push, but fetch first: if teammates pushed in the meantime, say so instead
 * of letting git reject the push. `ontoMain`: the branch for which the user agreed to "otherBranch".
 */
export async function safePush(root: string, { ontoMain, ...opts }: GitOptions & { ontoMain?: string } = {}): Promise<PushResult> {
  const branch = await currentBranch(root, opts);
  if (!branch) return { kind: 'detached' };
  if (!(await upstreamOf(root, opts))) return { kind: 'noUpstream' };
  const remote = await remoteOfBranch(root, branch, opts);
  const merge = (await runGit(root, ['config', '--get', `branch.${branch}.merge`], opts)).stdout.trim();
  // `git checkout -b feature origin/main` connects feature to main. (A local main or master under another name is fine.)
  const target = merge.replace(/^refs\/heads\//, '');
  if (ontoMain !== branch && remote && target !== branch && !['main', 'master'].includes(branch) && target === (await defaultBranch(root, remote, opts))) {
    return { kind: 'otherBranch', branch, upstream: target };
  }
  const f = await fetchUpstream(root, opts, branch);
  if (!f.ok) return { kind: 'error', message: f.message };
  if (!(await upstreamOf(root, opts))) return { kind: 'noUpstream' }; // deleted on the remote (fetch.prune)
  const incoming = await commitsBetween(root, 'HEAD..@{u}', 20, opts);
  if (incoming.length) {
    const count = Number((await runGit(root, ['rev-list', '--count', 'HEAD..@{u}'], opts)).stdout.trim()) || incoming.length;
    return { kind: 'behind', behind: count, incoming };
  }
  const ahead = Number((await runGit(root, ['rev-list', '--count', '@{u}..HEAD'], opts)).stdout.trim()) || 0;
  if (!ahead) return { kind: 'nothing' };
  // Push explicitly to the upstream branch: a bare `git push` (push.default=simple)
  // refuses when the local branch name differs from the upstream's name.
  const args = remote && merge ? ['push', remote, `HEAD:${merge}`] : ['push'];
  const r = await runGit(root, args, { timeoutMs: 120_000, ...opts });
  if (r.code === 0) return { kind: 'ok', pushed: ahead };
  const out = `${r.stdout}\n${r.stderr}`.trim();
  if (isProtectedRejection(out)) return { kind: 'protected', message: out };
  if (isRejected(out)) return { kind: 'rejected', message: out };
  return { kind: 'error', message: out };
}
