// Conflicts: what kind it is, which files are left, and settling the ones that
// can't be fixed as text (binary files, or one side deleted the file).
// No `vscode` import; tested against real repos.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { runGit, splitZ, type GitOptions, type GitResult } from './exec';

const FIELD = '\x1f';

/**
 * merge     – our commits and theirs touch the same lines (MERGE_HEAD exists)
 * autostash – the merge was fine but re-applying uncommitted work conflicted
 * rebase    – a rebase stopped while re-applying one of our commits
 * other     – unmerged files from something else (cherry-pick, squash, stash pop…)
 */
export type ConflictKind = 'merge' | 'autostash' | 'rebase' | 'other';

/** current / incoming: for kind "other", where git doesn't say whose version is whose. */
export type Side = 'mine' | 'team' | 'current' | 'incoming';

/** A file where the user picks a whole version instead of editing the text. */
export interface PickFile {
  file: string;
  reason: 'binary' | 'deleted';
  /** `deletes`: this side deleted the file, so choosing it deletes the file. */
  choices: Array<{ side: Side; deletes: boolean }>;
}

export interface ConflictState {
  kind: ConflictKind;
  /** Files that still contain unresolved conflicts. */
  files: string[];
  /** The ones among `files` that can't be fixed in a text or merge editor. */
  pick: PickFile[];
  /** Sha of the autostash entry (kind === 'autostash'). */
  stashSha?: string;
  /** Git will re-apply uncommitted work after the merge commit. */
  mergeAutostash?: boolean;
}

/**
 * Index stage holding each side. In a merge, stage 2 ("ours") is the user's
 * commit. An autostash or rebase puts the user's work on top of the team's, so
 * stage 2 is the team's version and stage 3 ("theirs") is the user's own.
 */
const STAGE: Record<ConflictKind, Partial<Record<Side, 2 | 3>>> = {
  merge: { mine: 2, team: 3 },
  autostash: { mine: 3, team: 2 },
  rebase: { mine: 3, team: 2 },
  other: { current: 2, incoming: 3 },
};

interface Blob {
  mode: string;
  sha: string;
}
/** Index entries of one unmerged file by stage (1 = common ancestor). */
type Stages = { 1?: Blob; 2?: Blob; 3?: Blob };

async function unmergedStages(root: string, opts?: GitOptions): Promise<Map<string, Stages>> {
  const r = await runGit(root, ['ls-files', '-u', '-z'], opts);
  const out = new Map<string, Stages>();
  if (r.code !== 0) return out;
  for (const entry of splitZ(r.stdout)) {
    const tab = entry.indexOf('\t');
    const [mode, sha, stage] = entry.slice(0, tab).split(' ');
    const file = entry.slice(tab + 1);
    const stages = out.get(file) ?? {};
    stages[Number(stage) as 1 | 2 | 3] = { mode, sha };
    out.set(file, stages);
  }
  return out;
}

export async function unmergedFiles(root: string, opts?: GitOptions): Promise<string[]> {
  return [...(await unmergedStages(root, opts)).keys()];
}

export async function topStash(root: string, opts?: GitOptions): Promise<{ sha: string; subject: string } | null> {
  const r = await runGit(root, ['stash', 'list', '--no-show-signature', '--max-count=1', `--format=%H${FIELD}%gs`], opts);
  const line = r.stdout.trim();
  if (r.code !== 0 || !line) return null;
  const [sha, subject] = line.split(FIELD);
  return { sha, subject: subject ?? '' };
}

const refExists = async (root: string, ref: string, opts?: GitOptions) => (await runGit(root, ['rev-parse', '-q', '--verify', ref], opts)).code === 0;

/** What git stopped in the middle of, other than a merge. */
export async function stoppedOperation(root: string, opts?: GitOptions): Promise<'rebase' | 'other' | null> {
  const names = ['rebase-merge', 'rebase-apply', 'rebase-apply/applying', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];
  const r = await runGit(root, ['rev-parse', ...names.flatMap((n) => ['--git-path', n])], opts);
  if (r.code !== 0) return null;
  const [rebaseMerge, rebaseApply, mailPatch, cherryPick, revert] = r.stdout.split(/\r?\n/).map((p) => !!p && existsSync(resolve(root, p)));
  // `git am` shares the rebase-apply folder, but its "theirs" is somebody's patch, not our commit.
  if (rebaseMerge || (rebaseApply && !mailPatch)) return 'rebase';
  return mailPatch || cherryPick || revert ? 'other' : null;
}

export async function getConflictState(root: string, opts?: GitOptions): Promise<ConflictState | null> {
  const [stages, merging] = await Promise.all([unmergedStages(root, opts), refExists(root, 'MERGE_HEAD', opts)]);
  const files = [...stages.keys()];
  if (!files.length && !merging) return null;
  const operation = files.length ? await stoppedOperation(root, opts) : null;
  const state = async (kind: ConflictKind, extra: Partial<ConflictState> = {}): Promise<ConflictState> => ({ kind, files, pick: await filesToPick(root, kind, stages, opts), ...extra });
  // A rebase re-creating one of our merges (--rebase=merges) isn't mirrored like its other steps.
  if (operation === 'rebase') return state(merging ? 'other' : 'rebase');
  if (merging) return state('merge', { mergeAutostash: await refExists(root, 'MERGE_AUTOSTASH', opts) });
  // With another operation stopped, an "autostash" entry on top of the stash is a leftover, not the cause.
  if (operation) return state('other');
  const stash = await topStash(root, opts);
  if (stash?.subject === 'autostash' && (await cameFromStash(root, stash.sha, stages, opts))) return state('autostash', { stashSha: stash.sha });
  return state('other');
}

/**
 * Did re-applying this stash cause the conflict? An autostash can also be left over
 * from earlier (or belong to another worktree) while e.g. `merge --squash` conflicted.
 * If it's the cause, its version of a file, or its deletion, is one side of a conflict.
 */
async function cameFromStash(root: string, stash: string, stages: Map<string, Stages>, opts?: GitOptions): Promise<boolean> {
  const r = await runGit(root, ['diff-tree', '-r', '-z', '--no-renames', `${stash}^1`, stash], opts);
  const blobs = new Set<string>();
  const deleted = new Set<string>();
  const deletedBlobs = new Set<string>(); // the team may have renamed the file we deleted
  const filled = new Set<string>(); // folders we added files to
  const tokens = splitZ(r.stdout);
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const [, , oldSha, sha, status] = tokens[i].split(' ');
    if (status === 'D') {
      deleted.add(tokens[i + 1]);
      deletedBlobs.add(oldSha);
    } else blobs.add(sha);
    if (status === 'A') filled.add(dirname(tokens[i + 1]));
  }
  return [...stages].some(([file, s]) => {
    if (s[3]) return blobs.has(s[3].sha);
    if (s[1]) return deleted.has(file) || deletedBlobs.has(s[1].sha);
    return deleted.has(file) || filled.has(dirname(file)); // the team's new file, moved along with the folder we renamed
  });
}

// ---------- files that need a whole version picked ----------

const GITLINK = '160000';
const SYMLINK = '120000';
/** Files whose merge driver never writes conflict markers worth editing. */
const NOT_TEXT_MERGE = new Set(['unset', 'binary', 'lfs']);

async function filesToPick(root: string, kind: ConflictKind, stages: Map<string, Stages>, opts?: GitOptions): Promise<PickFile[]> {
  if (!stages.size) return [];
  const attributes = await mergeAttributes(root, [...stages.keys()], opts);
  const pick = async ([file, s]: [string, Stages]): Promise<PickFile | null> => {
    const blobs = [s[1], s[2], s[3]].filter((b): b is Blob => !!b);
    if (blobs.some((b) => b.mode === GITLINK)) return null; // submodules: left to the user
    const deleted = !s[2] || !s[3];
    const binary = !deleted && (NOT_TEXT_MERGE.has(attributes.get(file) ?? '') || blobs.some((b) => b.mode === SYMLINK) || (await anyBinary(root, blobs, opts)));
    if (!deleted && !binary) return null;
    const left = s[2] ?? s[3];
    if (deleted && left && (await hasConflictMarkers(root, left, opts))) return null;
    const choices = (Object.entries(STAGE[kind]) as Array<[Side, 2 | 3]>).map(([side, stage]) => ({ side, deletes: !s[stage] }));
    if (!left) choices.length = 1; // gone on both sides (both renamed it): one button is enough
    return { file, reason: deleted ? 'deleted' : 'binary', choices };
  };
  const out: Array<PickFile | null> = [];
  const entries = [...stages];
  // A few at a time: each undecided file runs git.
  for (let i = 0; i < entries.length; i += 8) out.push(...(await Promise.all(entries.slice(i, i + 8).map(pick))));
  return out.filter((p): p is PickFile => !!p);
}

/**
 * When both sides renamed and edited a file, git stores its half-merged text, markers
 * included, as if it were one side's version: that has to be fixed as text.
 */
async function hasConflictMarkers(root: string, blob: Blob, opts?: GitOptions): Promise<boolean> {
  const text = (await runGit(root, ['cat-file', 'blob', blob.sha], opts)).stdout;
  return /^<{7,} /m.test(text) && /^={7,}\r?$/m.test(text) && /^>{7,} /m.test(text);
}

/** The `merge` attribute (.gitattributes) of each file that has one. */
async function mergeAttributes(root: string, files: string[], opts?: GitOptions): Promise<Map<string, string>> {
  const r = await runGit(root, ['check-attr', '-z', '--stdin', 'merge'], { ...opts, input: files.join('\0') + '\0' });
  const tokens = r.code === 0 ? r.stdout.split('\0') : [];
  const out = new Map<string, string>();
  for (let i = 0; i + 2 < tokens.length; i += 3) out.set(tokens[i], tokens[i + 2]);
  return out;
}

/** Contents never change for a pair of blob ids, so each pair is compared once. */
const binaryPairs = new Map<string, boolean>();

async function anyBinary(root: string, blobs: Blob[], opts?: GitOptions): Promise<boolean> {
  for (let i = 1; i < blobs.length; i++) {
    const [a, b] = [blobs[i - 1].sha, blobs[i].sha];
    const key = `${a} ${b}`;
    let binary = binaryPairs.get(key);
    if (binary === undefined) {
      const r = await runGit(root, ['diff', '--numstat', '--no-ext-diff', '--no-textconv', a, b], opts);
      binary = r.stdout.startsWith('-\t-\t'); // numstat has no line counts for binary files
      if (r.code === 0) {
        if (binaryPairs.size >= 1000) binaryPairs.clear();
        binaryPairs.set(key, binary);
      }
    }
    if (binary) return true;
  }
  return false;
}

export type SettleResult =
  | { kind: 'ok' }
  /** Not in conflict (any more): nothing was touched. */
  | { kind: 'settled' }
  /** "mine" / "team" can't be told apart here, or that version is half merged: nothing was touched. */
  | { kind: 'unclear' }
  | { kind: 'error'; message: string };

const settleError = (r: GitResult): SettleResult => ({ kind: 'error', message: (r.stderr || r.stdout).trim() });

/** Keep one side's version of a conflicted file (or its deletion) and stage it. */
export async function chooseSide(root: string, file: string, side: Side, opts?: GitOptions): Promise<SettleResult> {
  const stages = (await unmergedStages(root, opts)).get(file);
  // Looked up now, not when the button was drawn: the kind decides which stage is whose.
  const conflict = stages && (await getConflictState(root, opts));
  if (!stages || !conflict) return { kind: 'settled' };
  const stage = STAGE[conflict.kind][side];
  if (!stage) return { kind: 'unclear' };
  const git = async (command: string, ...args: string[]) => {
    const run = (...extra: string[]) => runGit(root, ['--literal-pathspecs', command, ...extra, ...args, '--', file], opts);
    const r = await run();
    // Older git doesn't know --sparse, so only when it asks for it.
    return r.code !== 0 && command !== 'checkout' && /sparse-checkout/.test(r.stderr) ? run('--sparse') : r;
  };
  const chosen = stages[stage];
  if (!chosen) {
    const removed = await git('rm', '-q', '-f');
    return removed.code === 0 ? { kind: 'ok' } : settleError(removed);
  }
  if (!(stages[2] && stages[3]) && (await hasConflictMarkers(root, chosen, opts))) return { kind: 'unclear' };
  const written = await git('checkout', stage === 2 ? '--ours' : '--theirs');
  if (written.code !== 0) return settleError(written);
  // With core.fileMode=false git doesn't look at the file's own executable bit.
  const chmod = chosen.mode === '100755' ? ['--chmod=+x'] : chosen.mode === '100644' ? ['--chmod=-x'] : [];
  const staged = await git('add', '-f', ...chmod);
  return staged.code === 0 ? { kind: 'ok' } : settleError(staged);
}

/** macOS folder settings: made by Finder, never worth tracking. */
export const isDsStore = (file: string): boolean => basename(file) === '.DS_Store';

/**
 * Settle every conflicted .DS_Store by no longer tracking it: the files stay on
 * disk, .gitignore gets a rule if none covers them, and nothing is committed.
 */
export async function untrackDsStore(root: string, opts?: GitOptions): Promise<SettleResult> {
  const files = (await unmergedFiles(root, opts)).filter(isDsStore);
  if (!files.length) return { kind: 'settled' };
  let covered = true;
  for (const f of files) covered &&= (await runGit(root, ['check-ignore', '-q', '--no-index', '--', f], opts)).code === 0;
  if (!covered) {
    const ignoreFile = join(root, '.gitignore');
    // Staged along only when that can't sweep up the user's own edits of .gitignore.
    const status = await runGit(root, ['status', '--porcelain', '--', '.gitignore'], opts);
    const clean = status.code === 0 && !status.stdout.trim();
    try {
      const text = existsSync(ignoreFile) ? readFileSync(ignoreFile, 'utf8') : '';
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      appendFileSync(ignoreFile, `${text && !text.endsWith('\n') ? eol : ''}.DS_Store${eol}`);
    } catch (e) {
      return { kind: 'error', message: e instanceof Error ? e.message : String(e) };
    }
    if (clean) await runGit(root, ['add', '--', '.gitignore'], opts);
  }
  const r = await runGit(root, ['--literal-pathspecs', 'rm', '-q', '-f', '--cached', '--', ...files], opts);
  return r.code === 0 ? { kind: 'ok' } : settleError(r);
}
