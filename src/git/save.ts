// "Save my work and send": commit everything that changed in one go. No `vscode` import; tested against real repos.
import { LOCAL_TIMEOUT_MS, runGit, type GitOptions } from './exec';
import { classifyError, type ErrorCode } from './repo';
import { getConflictState } from './conflicts';
import { parseStatus, type Change } from '../core/commitMessage';

/** Everything a commit of all changes would contain (new files too; ignored ones not). */
export async function localChanges(root: string, opts: GitOptions = {}): Promise<Change[]> {
  const r = await runGit(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], opts);
  return r.code === 0 ? parseStatus(r.stdout) : [];
}

export type SaveResult =
  | { kind: 'ok'; sha: string }
  | { kind: 'nothing' }
  | { kind: 'conflict' }
  | { kind: 'error'; code: ErrorCode; message: string };

/** Stage every change except `leaveOut` (which stays as it is on disk, not staged), then commit with `message`. */
export async function saveAll(root: string, message: string, leaveOut: string[] = [], opts: GitOptions = {}): Promise<SaveResult> {
  if (await getConflictState(root, opts)) return { kind: 'conflict' };
  const fail = (r: { stdout: string; stderr: string }) => {
    const text = `${r.stderr}\n${r.stdout}`.trim();
    return { kind: 'error' as const, code: classifyError(text), message: text };
  };
  const add = await runGit(root, ['add', '-A', '--', '.'], { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  if (add.code !== 0) return fail(add);
  if (leaveOut.length) {
    const input = leaveOut.join('\0') + '\0';
    const unstage = await runGit(root, ['--literal-pathspecs', 'reset', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opts, input });
    // No commit yet: there's nothing to reset to, so take them out of the index instead.
    if (unstage.code !== 0) {
      const rm = await runGit(root, ['--literal-pathspecs', 'rm', '-q', '--cached', '--ignore-unmatch', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opts, input });
      if (rm.code !== 0) return fail(rm);
    }
  }
  const staged = await runGit(root, ['diff', '--cached', '--quiet'], opts);
  if (staged.code === 0) return { kind: 'nothing' };
  const commit = await runGit(root, ['commit', '-q', '-m', message], { timeoutMs: LOCAL_TIMEOUT_MS, ...opts });
  if (commit.code !== 0) return fail(commit);
  const sha = (await runGit(root, ['rev-parse', 'HEAD'], opts)).stdout.trim();
  return { kind: 'ok', sha };
}
