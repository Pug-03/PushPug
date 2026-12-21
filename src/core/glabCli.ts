// GitLab API through the GitLab CLI (`glab`), for the background worker: it can't read VS Code's secret
// storage, but can use the user's own `glab auth login`. Same idea as ghCli.ts. No `vscode` import.
import { run } from './ghCli';
import type { ApiResponse, Requester } from './checks';

const GLAB_PATHS = ['/opt/homebrew/bin/glab', '/usr/local/bin/glab', 'glab'];

/** Path of an installed `glab`, else null. Whether it's signed in is per server: see glabSignedIn. */
export async function findGlab(paths: string[] = GLAB_PATHS): Promise<string | null> {
  for (const p of paths) {
    const r = await run(p, ['--version']);
    if (r.code === 0) return p;
  }
  return null;
}

export async function glabSignedIn(glab: string, host: string): Promise<boolean> {
  return (await run(glab, ['auth', 'status', '--hostname', host])).code === 0;
}

/** Paths are relative to /api/v4, as in core/gitlab.ts. */
export function glabRequester(glab: string, host: string): Requester {
  return async (path): Promise<ApiResponse> => {
    const r = await run(glab, ['api', '--hostname', host, path.replace(/^\//, '')]);
    if (r.code === 0) {
      try {
        return { status: 200, json: JSON.parse(r.stdout) };
      } catch {
        return { status: 200, text: r.stdout };
      }
    }
    const m = /HTTP (\d{3})|\b(\d{3}) [A-Z][a-z]/.exec(r.stderr);
    return { status: m ? Number(m[1] ?? m[2]) : 500 };
  };
}
