// "Save my work and send": what changed (from `git status`), a commit message Pug suggests for it, and files that
// look like passwords or keys, which shouldn't go into a commit without asking. No `vscode` import.

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed';
export interface Change {
  kind: ChangeKind;
  path: string;
  /** The old name of a renamed file. */
  from?: string;
}

/** `git status --porcelain=v1 -z` output, as the commit of everything (`git add -A`) would see it. */
export function parseStatus(z: string): Change[] {
  const tokens = z.split('\0').filter(Boolean);
  const out: Change[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const x = t[0];
    const y = t[1];
    const path = t.slice(3);
    if (x === 'R' || x === 'C') {
      const from = tokens[++i];
      out.push(x === 'R' ? { kind: 'renamed', path, from } : { kind: 'added', path });
    } else if (x === '?' || (x === 'A' && y !== 'D')) out.push({ kind: 'added', path });
    else if (x === 'A' && y === 'D') continue; // added, then deleted again: nothing to save
    else if (x === 'D' || y === 'D') out.push({ kind: 'deleted', path });
    else out.push({ kind: 'modified', path });
  }
  return out;
}

const VERB: Record<ChangeKind, string> = { added: 'Add', modified: 'Update', deleted: 'Remove', renamed: 'Rename' };
const base = (p: string) => p.replace(/\/+$/, '').split('/').pop() || p;
const dir = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

function list(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The folder all of these are in, if any. */
function commonFolder(paths: string[]): string {
  let common = dir(paths[0]).split('/').filter(Boolean);
  for (const p of paths.slice(1)) {
    const parts = dir(p).split('/');
    let i = 0;
    while (i < common.length && common[i] === parts[i]) i++;
    common = common.slice(0, i);
  }
  return common.join('/');
}

const MAX = 72;

/** A short commit message in the usual style ("Update app.ts and login.ts", "Add 3 files in src/pages"). */
export function suggestMessage(changes: Change[]): string {
  if (!changes.length) return '';
  if (changes.length === 1) {
    const c = changes[0];
    if (c.kind === 'renamed' && c.from) return fit(`Rename ${base(c.from)} to ${base(c.path)}`, changes);
    return fit(`${VERB[c.kind]} ${base(c.path)}`, changes);
  }
  const kinds = (['added', 'modified', 'deleted', 'renamed'] as ChangeKind[]).filter((k) => changes.some((c) => c.kind === k));
  // A few files: name them. "Add a.ts, update b.ts"
  if (changes.length <= 3) {
    const parts = kinds.map((k, i) => {
      const verb = i === 0 ? VERB[k] : VERB[k].toLowerCase();
      return `${verb} ${list(changes.filter((c) => c.kind === k).map((c) => base(c.path)))}`;
    });
    return fit(parts.join(', '), changes);
  }
  return counted(changes, kinds);
}

function counted(changes: Change[], kinds: ChangeKind[]): string {
  const where = commonFolder(changes.map((c) => c.path));
  const n = (k: ChangeKind) => changes.filter((c) => c.kind === k).length;
  const files = (count: number) => `${count} file${count === 1 ? '' : 's'}`;
  const text =
    kinds.length === 1
      ? `${VERB[kinds[0]]} ${files(changes.length)}`
      : kinds.map((k, i) => `${i === 0 ? VERB[k] : VERB[k].toLowerCase()} ${files(n(k))}`).join(', ');
  const full = where ? `${text} in ${where}` : text;
  return full.length <= MAX ? full : text;
}

function fit(text: string, changes: Change[]): string {
  if (text.length <= MAX) return text;
  const kinds = (['added', 'modified', 'deleted', 'renamed'] as ChangeKind[]).filter((k) => changes.some((c) => c.kind === k));
  return counted(changes, kinds);
}

/** New files whose names say they hold a password or key (`.env`, `id_rsa`, `*.pem`…). Examples and templates don't count. */
export function looksSecret(changes: Change[]): string[] {
  return changes
    .filter((c) => c.kind === 'added' || c.kind === 'renamed')
    .map((c) => c.path)
    .filter((p) => {
      const name = base(p).toLowerCase();
      if (/\.(example|sample|template|dist|tmpl)$/.test(name) || /\.example\./.test(name)) return false;
      return (
        /^\.env(\..+)?$/.test(name) ||
        /\.(pem|key|p12|pfx|keystore|jks|ppk)$/.test(name) ||
        /^id_(rsa|dsa|ecdsa|ed25519)$/.test(name) ||
        /^(credentials|secrets?|service-account)(\.[a-z]+)?$/.test(name) ||
        name === '.npmrc' ||
        name === '.netrc'
      );
    });
}
