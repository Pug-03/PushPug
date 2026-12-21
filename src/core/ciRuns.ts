// Which GitHub or GitLab project a remote points at. No `vscode` import.

/** "owner/repo" for github.com remotes (https, ssh and scp-like URLs), else null. */
export function githubSlug(remoteUrl: string): string | null {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(remoteUrl.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** A project on GitHub or GitLab. `host`: where GitLab runs (gitlab.com or a company's own server). */
export type Remote = { forge: 'github'; slug: string } | { forge: 'gitlab'; host: string; slug: string };

/**
 * GitLab project ("group/subgroup/project") and host for a remote on gitlab.com, on a server whose name has
 * "gitlab" in it, or on one of `hosts` (e.g. "git.example.com"). Ssh ports are dropped: the web runs on https.
 */
export function gitlabRemote(remoteUrl: string, hosts: string[] = []): { host: string; slug: string } | null {
  const url = remoteUrl.trim();
  const m =
    /^https?:\/\/(?:[^@/]+@)?([^/:\s]+(?::\d+)?)\/(.+?)(?:\.git)?\/?$/i.exec(url) ??
    /^ssh:\/\/(?:[^@/]+@)?([^/:\s]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/i.exec(url) ??
    /^(?:[^@/\s]+@)?([^/:\s]+):(?!\/)(.+?)(?:\.git)?\/?$/i.exec(url);
  if (!m) return null;
  const host = m[1].toLowerCase();
  const name = host.replace(/:\d+$/, '');
  const known = hosts.map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!/(^|\.|-)gitlab(\.|-|$)/.test(name) && !known.includes(host) && !known.includes(name)) return null;
  const slug = m[2].replace(/^\/+/, '');
  // A project lives in at least one group; "-/" starts GitLab's own pages, not a project.
  if (!slug.includes('/') || slug.split('/').some((p) => !p || p === '-')) return null;
  return { host, slug };
}

export function parseRemote(remoteUrl: string, gitlabHosts: string[] = []): Remote | null {
  const gh = githubSlug(remoteUrl);
  if (gh) return { forge: 'github', slug: gh };
  const gl = gitlabRemote(remoteUrl, gitlabHosts);
  return gl ? { forge: 'gitlab', ...gl } : null;
}

/** One string per project (GitHub ones stay "owner/repo", as stored before GitLab came along). */
export function remoteKey(r: Remote): string {
  return r.forge === 'github' ? r.slug : `gitlab:${r.host}/${r.slug}`;
}

export function remoteFromKey(key: string): Remote {
  const m = /^gitlab:([^/]+)\/(.+)$/.exec(key);
  return m ? { forge: 'gitlab', host: m[1], slug: m[2] } : { forge: 'github', slug: key };
}

/** The project's web page. */
export function webUrl(r: Remote): string {
  return r.forge === 'github' ? `https://github.com/${r.slug}` : `https://${r.host}/${r.slug}`;
}
