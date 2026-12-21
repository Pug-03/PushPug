// What is on disk next to what git tracks: untracked files, names on a disk that
// ignores case, and the .DS_Store files Finder leaves everywhere.
// No `vscode` import; tested against real repos.
import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, runGit, splitZ, type GitOptions } from './exec';

/** "a/b/c.txt": ["a", "a/b"]. Works for branch names too. */
export const foldersOf = (file: string): string[] => file.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));

/** What is at this path on disk, without following a link. */
export function kindOnDisk(root: string, file: string): 'file' | 'folder' | null {
  try {
    return lstatSync(join(root, file)).isDirectory() ? 'folder' : 'file';
  } catch {
    return null;
  }
}

/** Is `file` inside another repository in this one? Git lists only that folder ("lib/"), not the files in it. */
function inNestedRepo(root: string, file: string): boolean {
  const parts = file.split('/');
  return parts.some((_, i) => i > 0 && !!kindOnDisk(root, `${parts.slice(0, i).join('/')}/.git`));
}

/** On this disk `a.txt` and `A.txt` are the same file (macOS, Windows). */
export async function ignoresCase(root: string, opts?: GitOptions): Promise<boolean> {
  return (await runGit(root, ['config', '--type=bool', 'core.ignorecase'], opts)).stdout.trim() === 'true';
}

/** For comparing names on a disk that ignores case. */
export const fold = (name: string) => name.normalize('NFC').toLowerCase();

/** How a path is really written on a disk that ignores case. Git itself only knows that A is a. */
function nameOnDisk(root: string, file: string): string {
  let path = '';
  for (const part of file.split('/')) {
    let name = part;
    if (/[^\x00-\x7f]/.test(part)) {
      const names = readdirSync(join(root, path));
      name = names.find((n) => n === part) ?? names.find((n) => fold(n) === fold(part)) ?? part;
    }
    path = path ? `${path}/${name}` : name;
  }
  return path;
}

/**
 * What is on disk at these paths that git doesn't track (ignored files included): the
 * path itself, or the file that sits where one of its folders would have to be.
 */
export async function untrackedAt(root: string, files: string[], opts?: GitOptions): Promise<string[]> {
  const folders = new Map<string, boolean>();
  const isFile = (folder: string) => {
    if (!folders.has(folder)) folders.set(folder, kindOnDisk(root, folder) === 'file');
    return folders.get(folder);
  };
  const paths = files.map((file) => foldersOf(file).find(isFile) ?? file);
  const there = [...new Set(paths)].filter((f) => kindOnDisk(root, f));
  if (!there.length) return [];
  const anyCase = await ignoresCase(root, opts);
  const same = (f: string) => (anyCase ? fold(f) : f);
  const found: string[] = [];
  for (let i = 0; i < there.length; i += 200) {
    const part = there.slice(i, i + 200);
    const pathspecs = part.map((f) => `:(${anyCase ? 'icase,' : ''}literal)${anyCase ? nameOnDisk(root, f) : f}`);
    const listed = splitZ(await git(root, ['ls-files', '-o', '-z', '--', ...pathspecs], opts)).map(same);
    const exact = new Set(listed);
    found.push(...part.filter((f) => exact.has(same(f)) || listed.some((l) => l.startsWith(`${same(f)}/`) && !isFinderFile(l)) || inNestedRepo(root, f)));
  }
  return found;
}

/** Untracked files in these folders, ignored ones included. */
export async function untrackedIn(root: string, folders: string[], opts?: GitOptions): Promise<string[]> {
  if (!folders.length) return [];
  return splitZ((await runGit(root, ['--literal-pathspecs', 'ls-files', '-o', '-z', '--', ...folders], opts)).stdout);
}

/** macOS makes these by itself: nobody's work. */
export const isFinderFile = (file: string) => /(?:^|\/)\.DS_Store$/i.test(file);

export function removeFinderFile(root: string, file: string): void {
  if (isFinderFile(file) && kindOnDisk(root, file) === 'file') rmSync(join(root, file), { force: true });
}

/** Can `git hash-object --stdin-paths` read it? One path it can't read makes it stop. */
export function isHashable(root: string, file: string): boolean {
  if (file.includes('\n') || file.startsWith('"')) return false;
  try {
    return lstatSync(join(root, file)).isFile();
  } catch {
    return false;
  }
}

/** The files on disk that have the same content in `tree` ('' = staged). */
export async function sameContent(root: string, tree: string, files: string[], opts?: GitOptions): Promise<Set<string>> {
  const readable = files.filter((f) => isHashable(root, f));
  if (!readable.length) return new Set();
  const input = (lines: string[]) => ({ ...opts, input: lines.join('\n') + '\n' });
  const ours = await runGit(root, ['hash-object', '--stdin-paths'], input(readable));
  const theirs = await runGit(root, ['cat-file', '--batch-check=%(objectname)'], input(readable.map((f) => `${tree}:${f}`)));
  if (ours.code !== 0 || theirs.code !== 0) return new Set();
  const [a, b] = [ours, theirs].map((r) => r.stdout.split('\n'));
  return new Set(readable.filter((_, i) => a[i] && a[i] === b[i]));
}
