import * as vscode from 'vscode';
import { join } from 'node:path';
import { chooseSide, untrackDsStore, type SettleResult, type Side } from '../git/conflicts';
import { showGitError } from './gitErrors';
import { t } from './l10n';
import type { RepoManager } from './repoManager';

/** More than this many tabs at once is noise. */
const MAX_OPEN = 5;

/**
 * Opens files with conflicts and settles the ones no editor can fix. Those are
 * never handed to VS Code: its Merge Editor opens a broken tab for a binary
 * file without reporting an error.
 */
export class ConflictFiles {
  constructor(
    private readonly repos: RepoManager,
    private readonly log: vscode.OutputChannel,
    private readonly revealTeam: (root: string) => void,
  ) {}

  private needsPick(root: string, file: string): boolean {
    return !!this.repos.get(root)?.snapshot?.conflict?.pick.some((p) => p.file === file);
  }

  /** The first file that can be fixed as text. */
  firstText(root: string, files: string[]): string | undefined {
    return files.find((f) => !this.needsPick(root, f));
  }

  /** Open the text files with conflicts, and the Merge Editor for the first. */
  async openAll(root: string, files: string[]): Promise<void> {
    const text = files.filter((f) => !this.needsPick(root, f));
    for (const f of text.slice(0, MAX_OPEN)) {
      try {
        await vscode.window.showTextDocument(this.uri(root, f), { preview: false, preserveFocus: true });
      } catch (e) {
        this.log.appendLine(`[open] ${f}: ${e}`);
      }
    }
    if (text[0]) await this.openMergeEditor(root, text[0]);
  }

  async openMergeEditor(root: string, file: string): Promise<void> {
    if (this.needsPick(root, file)) return this.explainPick(root, file);
    try {
      await vscode.commands.executeCommand('git.openMergeEditor', this.uri(root, file));
    } catch (e) {
      this.log.appendLine(`[merge editor] ${file}: ${e}`);
      await this.openFile(root, file);
    }
  }

  async openFile(root: string, file: string): Promise<void> {
    if (this.needsPick(root, file)) return this.explainPick(root, file);
    try {
      await vscode.window.showTextDocument(this.uri(root, file), { preview: false });
    } catch (e) {
      this.log.appendLine(`[open] ${file}: ${e}`);
      void vscode.window.showWarningMessage(t('conflict.openFailed', file));
    }
  }

  /** "Use mine" / "Use teammate's". */
  async chooseSide(root: string, file: string, side: Side): Promise<void> {
    await this.settle(root, `${side} ${file}`, () => chooseSide(root, file, side));
  }

  /** Stop tracking conflicted .DS_Store files, once the user agrees. */
  async untrackDsStore(root: string): Promise<void> {
    const yes = t('conflict.dsStore.yes');
    if ((await vscode.window.showWarningMessage(t('conflict.dsStore.ask'), { modal: true }, yes)) !== yes) return;
    const r = await this.settle(root, 'untrack .DS_Store', () => untrackDsStore(root));
    if (r.kind === 'ok') void vscode.window.showInformationMessage(t('conflict.dsStore.done'));
  }

  private async settle(root: string, what: string, run: () => Promise<SettleResult>): Promise<SettleResult> {
    const r = await this.repos.withLock(root, run);
    this.log.appendLine(`[conflict] ${what}: ${r.kind}`);
    await this.repos.refresh(root, { fetch: false });
    if (r.kind === 'error') await showGitError(r.message);
    else if (r.kind === 'unclear') void vscode.window.showWarningMessage(t('conflict.unclear'));
    return r;
  }

  private async explainPick(root: string, file: string): Promise<void> {
    const help = t('btn.howToFix');
    const choice = await vscode.window.showWarningMessage(t('conflict.pickInstead', file), help);
    if (choice === help) this.revealTeam(root);
  }

  private uri(root: string, file: string): vscode.Uri {
    return vscode.Uri.file(join(root, file));
  }
}
