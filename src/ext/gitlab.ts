import * as vscode from 'vscode';
import type { Requester } from '../core/checks';
import { currentGitlabLogin, tokenPageUrl } from '../core/gitlab';
import { t } from './l10n';

/** GitLab's REST API on `host`, with a personal access token. */
export function gitlabRequester(host: string, token: string): Requester {
  return async (path, opts) => {
    const res = await fetch(`https://${host}/api/v4${path}`, {
      method: opts?.method ?? 'GET',
      headers: {
        'PRIVATE-TOKEN': token,
        'User-Agent': 'PushPug-VSCode',
        ...(opts?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: opts?.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(20_000),
    });
    const remaining = res.headers.get('ratelimit-remaining');
    const reset = res.headers.get('ratelimit-reset');
    const base = { status: res.status, remaining: remaining === null ? undefined : Number(remaining), resetAt: reset === null ? undefined : Number(reset) * 1000 };
    if (!res.ok) return { ...base, json: await res.json().catch(() => undefined) };
    return opts?.raw ? { ...base, text: await res.text() } : { ...base, json: await res.json() };
  };
}

/** Extra servers (without "gitlab" in their name) to treat as GitLab: the `pushpug.gitlab.hosts` setting. */
export function gitlabHosts(): string[] {
  return vscode.workspace.getConfiguration('pushpug').get<string[]>('gitlab.hosts', []);
}

/**
 * GitLab sign-in: a personal access token per server, kept in VS Code's secret storage
 * (the system keychain). VS Code has no GitLab sign-in of its own.
 */
export class GitlabAuth implements vscode.Disposable {
  private readonly cache = new Map<string, string | undefined>();
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;

  constructor(private readonly secrets: vscode.SecretStorage | undefined) {}

  private key(host: string): string {
    return `pushpug.gitlab.token:${host}`;
  }

  async token(host: string): Promise<string | undefined> {
    if (!this.cache.has(host)) this.cache.set(host, (await this.secrets?.get(this.key(host)).then(undefined, () => undefined)) || undefined);
    return this.cache.get(host);
  }

  async requester(host: string): Promise<Requester | null> {
    const token = await this.token(host);
    return token ? gitlabRequester(host, token) : null;
  }

  /** Ask for a token (offering the page that makes one), check it with GitLab, then keep it. */
  async signIn(host: string): Promise<boolean> {
    const make = t('gitlab.btn.makeToken');
    const have = t('gitlab.btn.haveToken');
    const choice = await vscode.window.showInformationMessage(t('gitlab.signIn.intro', host), { modal: true }, make, have);
    if (!choice) return false;
    if (choice === make) await vscode.env.openExternal(vscode.Uri.parse(tokenPageUrl(host)));
    const token = (
      await vscode.window.showInputBox({
        title: t('gitlab.signIn.title', host),
        prompt: t('gitlab.signIn.prompt'),
        password: true,
        ignoreFocusOut: true,
        validateInput: (v) => (v.trim() ? undefined : t('gitlab.signIn.empty')),
      })
    )?.trim();
    if (!token) return false;
    let login: string | null = null;
    try {
      login = await currentGitlabLogin(gitlabRequester(host, token));
    } catch {
      /* answered below */
    }
    if (!login) {
      void vscode.window.showErrorMessage(t('gitlab.signIn.bad', host));
      return false;
    }
    await this.secrets?.store(this.key(host), token);
    this.cache.set(host, token);
    this.emitter.fire();
    void vscode.window.showInformationMessage(t('gitlab.signIn.ok', login, host));
    return true;
  }

  async signOut(host: string): Promise<void> {
    await this.secrets?.delete(this.key(host));
    this.cache.set(host, undefined);
    this.emitter.fire();
    void vscode.window.showInformationMessage(t('gitlab.signOut.ok', host));
  }

  dispose(): void {
    this.emitter.dispose();
  }
}
