import * as vscode from 'vscode';
import type { ErrorCode } from '../git/repo';
import { explainGitError } from '../core/gitErrors';
import { t } from './l10n';

/** Plain-language text for a git failure: the matching explanation + how to fix it. */
export function errorText(code: ErrorCode, message: string): string {
  const key = explainGitError(message);
  if (key !== 'unknown') return `${t(`gerr.${key}.title` as 'gerr.rejected.title')} ${t(`gerr.${key}.fix` as 'gerr.rejected.fix')}`;
  if (code === 'other') return t('err.other', message.split('\n').filter(Boolean).slice(-1)[0] ?? '');
  return t(`err.${code}`);
}

/** Show a git error explained, with "Show full message" for the original text. */
export async function showGitError(message: string, code: ErrorCode = 'other'): Promise<void> {
  const full = t('btn.fullMessage');
  const choice = await vscode.window.showErrorMessage(errorText(code, message), full);
  if (choice === full) await vscode.window.showInformationMessage(t('gerr.fullTitle'), { modal: true, detail: message.trim() || '—' });
}
