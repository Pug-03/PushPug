import * as vscode from 'vscode';
import { currentBranch, pull, mergeRef, finishMerge, type PullResult } from '../git/repo';
import { getConflictState } from '../git/conflicts';
import { listFiles } from '../core/messages';
import type { RepoEntry, RepoManager } from './repoManager';
import type { Alerts } from './alerts';
import { ConflictFiles } from './conflictFiles';
import { showGitError } from './gitErrors';
import { t } from './l10n';
import { captureBeforePull, captureConflict, cancelPull, finishUndoRecord, undoMerge, safePush, UNDO_WINDOW_MS, type BeforePull, type PushResult, type UndoRecord } from '../git/safety';
import { isProtectedRejection, isRejected } from '../git/branches';
import { localChanges, saveAll } from '../git/save';
import { looksSecret, suggestMessage } from '../core/commitMessage';

/** User-facing commands: pull, open conflicts, finish merge. */
export class Actions {
  /** Webview / commands can ask to reveal the team view focused on one repo. */
  revealTeam: (root?: string) => void = () => undefined;
  /** The branch only accepts pull requests: send the work for review instead. */
  onSendForReview: (root: string) => Promise<unknown> = async () => undefined;

  /** Repos being pushed right now: a second click does nothing. */
  private readonly pushing = new Set<RepoEntry>();

  /** Opening and settling files with conflicts. */
  readonly conflicts: ConflictFiles;

  constructor(
    private readonly repos: RepoManager,
    private readonly alerts: Alerts,
    private readonly log: vscode.OutputChannel,
  ) {
    this.conflicts = new ConflictFiles(repos, log, (root) => this.revealTeam(root));
  }

  async pickRepo(filter: (e: RepoEntry) => boolean): Promise<RepoEntry | undefined> {
    const candidates = this.repos.list().filter(filter);
    if (candidates.length <= 1) return candidates[0];
    const picked = await vscode.window.showQuickPick(
      candidates.map((e) => ({ label: e.name, description: e.snapshot?.upstream ?? '', detail: e.root, entry: e })),
      { placeHolder: t('pick.repo') },
    );
    return picked?.entry;
  }

  async pull(root?: string): Promise<PullResult | undefined> {
    const waiting = (e: RepoEntry) => e.snapshot?.state === 'behind' || e.snapshot?.state === 'conflict';
    const entry = root ? this.repos.get(root) : this.repos.list().some(waiting) ? await this.pickRepo(waiting) : this.repos.list()[0];
    if (!entry || entry.phase === 'pulling') return undefined;
    const target = entry.root;
    let undo: UndoRecord | null = null;
    const result = await this.runMerge(entry, 'pull', async () => {
      const before = await captureBeforePull(target).catch(() => null);
      const r = await pull(target);
      if (r.kind === 'ok' && before) undo = await finishUndoRecord(target, { ...before, alreadyHere: r.alreadyHere }).catch(() => null);
      // Only a pull that merged something replaces the undo; an up-to-date or failed one keeps the earlier undo.
      if (r.kind === 'ok') entry.undo = undo ?? undefined;
      await this.rememberConflict(entry, before, r, '@{u}');
      return r;
    });
    if (result.kind === 'ok' || result.kind === 'upToDate') this.alerts.clear(target);
    await this.report(entry, result);
    return result;
  }

  /** Merge another ref (the latest main) into the current branch, reported like a pull. */
  async mergeFrom(root: string, ref: string): Promise<PullResult | undefined> {
    const entry = this.repos.get(root);
    if (!entry || entry.phase === 'pulling') return undefined;
    const result = await this.runMerge(entry, `merge ${ref}`, async () => {
      const before = await captureBeforePull(root).catch(() => null);
      const r = await mergeRef(root, ref);
      await this.rememberConflict(entry, before, r, ref);
      return r;
    });
    // Success is announced by the caller, which knows what comes next.
    if (result.kind !== 'ok' || result.stashKept) await this.report(entry, result);
    return result;
  }

  /** A merge that stopped at a conflict can be cancelled while that conflict is there. */
  private async rememberConflict(entry: RepoEntry, before: BeforePull | null, r: PullResult, theirs: string): Promise<void> {
    if (r.kind === 'mergeConflict' || r.kind === 'autostashConflict') {
      entry.cancel = before ? ((await captureConflict(entry.root, { ...before, alreadyHere: r.alreadyHere }, theirs).catch(() => null)) ?? undefined) : undefined;
    } else if (r.kind !== 'blocked') entry.cancel = undefined;
  }

  /** Run a merge with the repo locked and shown as "pulling", then bring the view up to date. */
  private async runMerge(entry: RepoEntry, what: string, merge: () => Promise<PullResult>): Promise<PullResult> {
    // Before waiting for the lock (a check may be fetching), so the click shows at once and can't be queued twice.
    this.repos.setPhase(entry.root, 'pulling');
    try {
      const result = await this.repos.withLock(entry.root, async () => {
        const undo = entry.undo;
        const r = await merge();
        // The undo of an earlier pull doesn't reach past this merge.
        if ((r.kind === 'ok' || r.kind === 'autostashConflict') && entry.undo === undo) entry.undo = undefined;
        return r;
      });
      await this.settle(entry, what, result);
      return result;
    } finally {
      // After the refresh, so the old "new commits" doesn't come back for a moment.
      this.repos.setPhase(entry.root, 'idle');
    }
  }

  /** Remember what a merge left behind and refresh the repo. */
  private async settle(entry: RepoEntry, what: string, result: PullResult): Promise<void> {
    this.log.appendLine(`[${what}] ${entry.name}: ${result.kind}`);
    if (result.kind === 'autostashConflict') await this.repos.rememberAutostash(entry.root, result.stashSha);
    // Keeps the last success on screen when there was nothing left to finish.
    if (what !== 'finishMerge' || result.kind !== 'upToDate') this.repos.setLastResult(entry.root, result);
    // After a pull they know what's new. Finishing a merge, or merging main, says nothing about this branch.
    await this.repos.refresh(entry.root, { fetch: false, quiet: what === 'pull' && result.kind !== 'error' });
  }

  private async report(entry: RepoEntry, result: PullResult): Promise<void> {
    switch (result.kind) {
      case 'ok': {
        // Not awaited: callers (e.g. "merge, then push") must not wait for the message to be dismissed.
        const undo = t('btn.undoMerge');
        const buttons = entry.undo ? [undo] : [];
        const shown = result.stashKept
          ? vscode.window.showWarningMessage(t('pull.stashKept', result.pulled), ...buttons)
          : vscode.window.showInformationMessage(result.autostashed ? t('pull.okLocal', result.pulled) : t('pull.ok', result.pulled), ...buttons);
        void shown.then((choice) => {
          if (choice === undo) void this.undo(entry.root);
        });
        return;
      }
      case 'upToDate':
        void vscode.window.showInformationMessage(t('pull.upToDate'));
        return;
      case 'mergeConflict': {
        const text = t('pull.mergeConflict', result.files.length) + (result.mergeAutostash ? ' ' + t('pull.mergeConflictStash') : '');
        await this.showConflict(entry, result.files, text);
        return;
      }
      case 'autostashConflict':
        await this.showConflict(entry, result.files, t('pull.autostashConflict', result.files.length));
        return;
      case 'blocked': {
        const c = result.conflict;
        if (c.kind === 'merge' && c.files.length === 0) {
          const choice = await vscode.window.showWarningMessage(t('pull.blockedReady'), t('btn.finishMerge'));
          if (choice) await this.finishMerge(entry.root);
          return;
        }
        await this.showConflict(entry, c.files, t('pull.blocked', c.files.length));
        return;
      }
      case 'noUpstream':
        void vscode.window.showInformationMessage(t('pull.noUpstream'));
        return;
      case 'detached':
        void vscode.window.showWarningMessage(t('pull.detached'));
        return;
      case 'untrackedInTheWay':
        void vscode.window.showWarningMessage(t('pull.untracked', listFiles(result.files, 5)));
        return;
      case 'untrackedByYou':
        void vscode.window.showWarningMessage(t('pull.untrackedByYou', listFiles(result.files, 5)));
        return;
      case 'nameClash':
        void vscode.window.showWarningMessage(t('pull.nameClash', listFiles(result.files, 5)));
        return;
      case 'error':
        await showGitError(result.message, result.code);
        return;
    }
  }

  /** Open the files, then offer help. The offer isn't awaited: callers must not wait for it to be dismissed. */
  private async showConflict(entry: RepoEntry, files: string[], text: string): Promise<void> {
    await this.conflicts.openAll(entry.root, files);
    const first = this.conflicts.firstText(entry.root, files);
    const editor = t('btn.openMergeEditor');
    const help = t('btn.howToFix');
    const cancel = t('btn.cancelPull');
    const buttons = [...(first ? [editor] : []), help, ...(entry.cancel ? [cancel] : [])];
    void vscode.window.showWarningMessage(`${text} (${listFiles(files)})`, ...buttons).then((choice) => {
      if (choice === editor && first) void this.conflicts.openMergeEditor(entry.root, first);
      else if (choice === help) this.revealTeam(entry.root);
      else if (choice === cancel) void this.cancelPull(entry.root);
    });
  }

  async showConflicts(root?: string): Promise<void> {
    const entry = root ? this.repos.get(root) : await this.pickRepo((e) => e.snapshot?.state === 'conflict');
    if (!entry) return this.revealTeam();
    this.revealTeam(entry.root);
    const c = entry.snapshot?.conflict;
    if (c && c.files.length) await this.conflicts.openAll(entry.root, c.files);
  }

  async finishMerge(root?: string): Promise<void> {
    const entry = root
      ? this.repos.get(root)
      : await this.pickRepo((e) => e.snapshot?.conflict?.kind === 'merge');
    if (!entry || entry.phase === 'pulling') return;
    let open = true;
    const result = await this.runMerge(entry, 'finishMerge', async () => {
      open = (await getConflictState(entry.root))?.kind === 'merge';
      return finishMerge(entry.root);
    });
    if (!open) return; // finished already, e.g. in the terminal, or an old pop-up's button: nothing to say
    if (result.kind === 'ok') {
      entry.cancel = undefined;
      this.alerts.clear(entry.root);
      if (result.stashKept) return this.report(entry, result);
      void vscode.window.showInformationMessage(t('merge.finished'));
    } else {
      await this.report(entry, result);
    }
  }

  /** "Undo the last merge": back to exactly how it was, uncommitted work included. */
  async undo(root?: string): Promise<void> {
    // In the middle of a conflict, "undo" means cancelling the pull that stopped there.
    const stopped = root ? this.repos.get(root) : this.repos.list().find((e) => this.canCancel(e.root));
    if (stopped && this.canCancel(stopped.root)) return this.cancelPull(stopped.root);
    const entry = root ? this.repos.get(root) : this.repos.list().filter((e) => e.undo && Date.now() - e.undo.at < UNDO_WINDOW_MS).sort((a, b) => b.undo!.at - a.undo!.at)[0];
    const rec = entry?.undo;
    if (!entry || !rec) {
      void vscode.window.showInformationMessage(t('undo.none'));
      return;
    }
    const r = await this.repos.withLock(entry.root, () => undoMerge(rec));
    this.log.appendLine(`[undo] ${entry.name}: ${r.kind}`);
    if (r.kind === 'ok' || r.kind === 'expired' || r.kind === 'committed') entry.undo = undefined;
    await this.repos.refresh(entry.root, { fetch: false });
    switch (r.kind) {
      case 'ok':
        void vscode.window.showInformationMessage(t('undo.ok'));
        return;
      case 'expired':
        void vscode.window.showInformationMessage(t('undo.expired'));
        return;
      case 'committed':
        void vscode.window.showWarningMessage(t('undo.committed'));
        return;
      case 'otherBranch':
        void vscode.window.showWarningMessage(t('undo.otherBranch', r.branch));
        return;
      case 'changed':
        void vscode.window.showWarningMessage(t('undo.changed'));
        return;
      case 'error':
        await showGitError(r.message);
        return;
    }
  }

  /**
   * Push, but check the remote first; offer "merge, then push" when teammates pushed.
   * `ontoMain`: the branch the user agreed to push to main. Another one is asked about again.
   */
  async push(root?: string, ontoMain?: string): Promise<PushResult | undefined> {
    const entry = root ? this.repos.get(root) : await this.pickRepo(() => true);
    if (!entry || this.pushing.has(entry)) return undefined;
    this.pushing.add(entry);
    let r: PushResult;
    try {
      r = await this.repos.withLock(entry.root, () => safePush(entry.root, { ontoMain }));
      this.log.appendLine(`[push] ${entry.name}: ${r.kind}`);
      await this.repos.refresh(entry.root, { fetch: false, quiet: r.kind === 'behind' || r.kind === 'rejected' });
    } finally {
      this.pushing.delete(entry);
    }
    await this.reportPush(entry, r, ontoMain);
    return r;
  }

  private async reportPush(entry: RepoEntry, r: PushResult, ontoMain?: string): Promise<void> {
    switch (r.kind) {
      case 'ok':
        void vscode.window.showInformationMessage(t('push.ok', r.pushed));
        return;
      case 'nothing':
        void vscode.window.showInformationMessage(t('push.nothing'));
        return;
      case 'behind':
        await this.offerMergeThenPush(entry, t('push.behind', r.behind, [...new Set(r.incoming.map((c) => c.author))].join(', ')), undefined, ontoMain);
        return;
      case 'rejected':
        await this.offerMergeThenPush(entry, t('push.rejected'), r.message, ontoMain);
        return;
      case 'protected':
        await this.offerSendForReview(entry, r.message);
        return;
      case 'otherBranch': {
        const send = t('pr.btn.sendInstead');
        const onto = t('push.btn.onto', r.upstream);
        const choice = await vscode.window.showWarningMessage(t('push.otherBranch', r.branch, r.upstream), send, onto);
        if (choice === send) await this.onSendForReview(entry.root);
        else if (choice === onto) await this.push(entry.root, r.branch);
        return;
      }
      case 'noUpstream':
        void vscode.window.showInformationMessage(t('pull.noUpstream'));
        return;
      case 'detached':
        void vscode.window.showWarningMessage(t('pull.detached'));
        return;
      case 'error':
        await showGitError(r.message);
        return;
    }
  }

  /** Teammates' commits are on the remote: merge them in, then push. True when everything is pushed. */
  async offerMergeThenPush(entry: RepoEntry, text: string, full?: string, ontoMain?: string): Promise<boolean> {
    const go = t('btn.mergeThenPush');
    const buttons = full ? [go, t('btn.fullMessage')] : [go];
    const branch = await currentBranch(entry.root);
    const choice = await vscode.window.showWarningMessage(text, ...buttons);
    if (choice === t('btn.fullMessage') && full) {
      await vscode.window.showInformationMessage(t('gerr.fullTitle'), { modal: true, detail: full });
      return this.offerMergeThenPush(entry, text, undefined, ontoMain);
    }
    if (choice !== go) return false;
    if ((await currentBranch(entry.root)) !== branch) {
      void vscode.window.showInformationMessage(t('push.switched'));
      return false;
    }
    const pulled = await this.pull(entry.root);
    if (pulled?.kind !== 'ok' && pulled?.kind !== 'upToDate') return false;
    const pushed = await this.push(entry.root, ontoMain);
    return pushed?.kind === 'ok' || pushed?.kind === 'nothing';
  }

  /** The branch only accepts pull requests: offer to send the commits for review instead. */
  async offerSendForReview(entry: RepoEntry, full: string): Promise<void> {
    const send = t('pr.btn.sendInstead');
    const choice = await vscode.window.showWarningMessage(t('push.protected'), send, t('btn.fullMessage'));
    if (choice === send) await this.onSendForReview(entry.root);
    else if (choice === t('btn.fullMessage')) await vscode.window.showInformationMessage(t('gerr.fullTitle'), { modal: true, detail: full });
  }

  /** For VS Code's own Push / Sync: explain a rejected push and offer to fix it. */
  async handlePushError(root: string, stderr: string): Promise<boolean> {
    const entry = this.repos.get(root);
    if (!entry) return false;
    if (isProtectedRejection(stderr)) {
      void this.offerSendForReview(entry, stderr);
      return true;
    }
    if (!isRejected(stderr)) return false;
    void this.offerMergeThenPush(entry, t('push.rejected'), stderr);
    return true;
  }

  /**
   * "Save my work and send": Pug suggests a commit message for everything that changed, commits it all (asking first
   * about files that look like passwords or keys), then pushes the way "Push (Check First)" does.
   */
  async saveAndSend(root?: string): Promise<void> {
    const entry = root ? this.repos.get(root) : await this.pickRepo((e) => (e.snapshot?.changed ?? 0) > 0 || (e.snapshot?.ahead ?? 0) > 0);
    if (!entry || entry.phase === 'pulling' || this.pushing.has(entry)) return;
    if (entry.snapshot?.state === 'conflict') return void vscode.window.showWarningMessage(t('save.conflict'));
    const changes = await localChanges(entry.root);
    if (!changes.length) {
      if ((entry.snapshot?.ahead ?? 0) > 0) return void (await this.push(entry.root));
      return void vscode.window.showInformationMessage(t('save.nothing'));
    }
    let leaveOut: string[] = [];
    const risky = looksSecret(changes);
    if (risky.length) {
      const out = t('save.leaveOut');
      const keep = t('save.includeAnyway');
      const choice = await vscode.window.showWarningMessage(t('save.secrets', listFiles(risky, 5)), { modal: true }, out, keep);
      if (!choice) return;
      if (choice === out) leaveOut = risky;
    }
    const saving = changes.filter((c) => !leaveOut.includes(c.path));
    if (!saving.length) return void vscode.window.showInformationMessage(t('save.nothing'));
    const message = (
      await vscode.window.showInputBox({
        title: t('save.title', saving.length),
        prompt: t('save.prompt'),
        value: suggestMessage(saving),
        ignoreFocusOut: true,
        validateInput: (v) => (v.trim() ? undefined : t('save.empty')),
      })
    )?.trim();
    if (!message) return;
    const r = await this.repos.withLock(entry.root, () => saveAll(entry.root, message, leaveOut));
    this.log.appendLine(`[save] ${entry.name}: ${r.kind}`);
    await this.repos.refresh(entry.root, { fetch: false, quiet: true });
    if (r.kind === 'conflict') return void vscode.window.showWarningMessage(t('save.conflict'));
    if (r.kind === 'nothing') return void vscode.window.showInformationMessage(t('save.nothing'));
    if (r.kind === 'error') return showGitError(r.message, r.code);
    await this.push(entry.root);
  }

  /** Can the pull that stopped at this repo's conflict be cancelled? (For the team view.) */
  canCancel(root: string): boolean {
    const entry = this.repos.get(root);
    return !!entry?.cancel && entry.snapshot?.state === 'conflict';
  }

  /** "Cancel the pull": back to how it was before a pull that stopped at a conflict, uncommitted work included. */
  async cancelPull(root: string): Promise<void> {
    const entry = this.repos.get(root);
    const rec = entry?.cancel;
    if (!entry || !rec || entry.phase === 'pulling') return;
    let r = await this.repos.withLock(entry.root, () => cancelPull(rec));
    if (r.kind === 'edited') {
      const discard = t('cancel.discard');
      const choice = await vscode.window.showWarningMessage(t('cancel.edited', listFiles(r.files, 5)), { modal: true }, discard);
      if (choice !== discard) return;
      r = await this.repos.withLock(entry.root, () => cancelPull(rec, { discardEdits: true }));
    }
    this.log.appendLine(`[cancel] ${entry.name}: ${r.kind}`);
    if (r.kind === 'ok' || r.kind === 'gone') entry.cancel = undefined;
    if (r.kind === 'ok') this.repos.setLastResult(entry.root, { kind: 'upToDate' });
    await this.repos.refresh(entry.root, { fetch: false });
    switch (r.kind) {
      case 'ok':
        void vscode.window.showInformationMessage(t('cancel.ok'));
        return;
      case 'gone':
        void vscode.window.showInformationMessage(t('cancel.gone'));
        return;
      case 'changed':
        void vscode.window.showWarningMessage(t('cancel.changed'));
        return;
      case 'otherBranch':
        void vscode.window.showWarningMessage(t('cancel.otherBranch', r.branch));
        return;
      case 'edited':
        return;
      case 'error':
        await showGitError(r.message);
        return;
    }
  }

  /** Seconds of undo left for a repo (for the team view). */
  undoLeft(root: string): number {
    const rec = this.repos.get(root)?.undo;
    return rec ? Math.max(0, Math.round((rec.at + UNDO_WINDOW_MS - Date.now()) / 1000)) : 0;
  }
}

