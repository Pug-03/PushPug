// Runs inside a real VS Code extension host (see scripts/smoke/run.mjs).
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) { if (!cond) throw new Error('ASSERT: ' + msg); }

exports.run = async function () {
  const log = [];
  try {
    await steps(log);
  } catch (e) {
    fs.writeFileSync(process.env.PUSHPUG_SMOKE_RESULT + '.err', String(e && e.stack) + '\nlog: ' + log.join(', '));
    throw e;
  }
};

async function steps(log) {
  const ext = vscode.extensions.all.find((e) => e.packageJSON.name === 'pushpug');
  assert(ext, 'extension found');
  await ext.activate();
  log.push('activated');
  const cmds = await vscode.commands.getCommands(true);
  for (const c of ['pushpug.pull', 'pushpug.checkNow', 'pushpug.setup', 'pushpug.showTeam', 'pushpug.testNotification', 'pushpug.switchMode', 'pushpug.openSettings', 'pushpug.push', 'pushpug.undoMerge', 'pushpug.snooze', 'pushpug.startTask', 'pushpug.sendForReview', 'pushpug.updateFromMain', 'pushpug.finishTask', 'pushpug.openPullRequest']) assert(cmds.includes(c), c);
  log.push('commands ok');

  await sleep(1500);
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => t.label));
  assert(tabs.some((l) => /PushPug|ตั้งค่า/.test(l)), 'wizard opened on first run: ' + tabs.join(','));
  log.push('wizard opened');

  await vscode.commands.executeCommand('pushpug.team.focus');
  log.push('team view focused');
  let diag;
  for (let i = 0; i < 50 && !diag; i++) {
    await sleep(200);
    diag = await vscode.commands.executeCommand('pushpug._diag');
  }
  assert(diag, 'team view reported back');
  assert(diag.gsap && diag.morph, 'animation library loaded in the webview: ' + JSON.stringify(diag));
  assert(diag.errors.length === 0, 'no script errors in the webview: ' + JSON.stringify(diag.errors));
  log.push('team view animation ok');

  const bob = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const alice = path.join(path.dirname(bob), 'alice');
  fs.writeFileSync(path.join(alice, 'from-alice.txt'), 'hello from alice');
  execFileSync('git', ['add', '-A'], { cwd: alice });
  execFileSync('git', ['commit', '-qm', 'Alice adds a file'], { cwd: alice });
  execFileSync('git', ['push', '-q'], { cwd: alice });
  fs.writeFileSync(path.join(bob, 'bob-wip.txt'), 'uncommitted work');

  await vscode.commands.executeCommand('pushpug.checkNow');
  await vscode.commands.executeCommand('pushpug.pull', bob);
  await sleep(500);
  assert(fs.existsSync(path.join(bob, 'from-alice.txt')), 'pulled file present');
  assert(fs.readFileSync(path.join(bob, 'bob-wip.txt'), 'utf8') === 'uncommitted work', 'wip kept');
  log.push('pull ok');

  // Undo the merge: back to before, uncommitted work still there; then pull again.
  await vscode.commands.executeCommand('pushpug.undoMerge', bob);
  await sleep(300);
  assert(!fs.existsSync(path.join(bob, 'from-alice.txt')), 'undo removed the merged file');
  assert(fs.readFileSync(path.join(bob, 'bob-wip.txt'), 'utf8') === 'uncommitted work', 'wip kept after undo');
  await vscode.commands.executeCommand('pushpug.pull', bob);
  await sleep(300);
  assert(fs.existsSync(path.join(bob, 'from-alice.txt')), 'pulled again');
  log.push('undo ok');

  // A binary file changed on both sides: no broken "Merging: …" tab, and the conflict is left for the user to settle.
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' });
  const bytes = (repo, n) => fs.writeFileSync(path.join(repo, '.DS_Store'), Buffer.from([0, n, n]));
  bytes(alice, 1);
  g(alice, 'add', '-Af');
  g(alice, 'commit', '-qm', 'Alice adds a binary file');
  g(alice, 'push', '-q');
  await vscode.commands.executeCommand('pushpug.pull', bob);
  bytes(alice, 2);
  g(alice, 'commit', '-qam', 'Alice changes it');
  g(alice, 'push', '-q');
  bytes(bob, 3);
  await vscode.commands.executeCommand('pushpug.pull', bob);
  await sleep(800);
  assert(/^UU \.DS_Store/m.test(g(bob, 'status', '--porcelain')), 'binary file in conflict: ' + g(bob, 'status', '--porcelain'));
  const merging = vscode.window.tabGroups.all.flatMap((x) => x.tabs.map((t) => t.label)).filter((l) => /DS_Store/.test(l));
  assert(merging.length === 0, 'no tab opened for the binary file: ' + merging.join(','));
  g(bob, 'checkout', '-q', '--theirs', '--', '.DS_Store');
  g(bob, 'add', '.DS_Store');
  await vscode.commands.executeCommand('pushpug.checkNow');
  assert(g(bob, 'stash', 'list').trim() === '', 'backup cleaned up once settled');
  log.push('binary conflict ok');

  const storage = path.join(process.env.PUSHPUG_SMOKE_USERDIR, 'User', 'globalStorage', ext.id.toLowerCase());
  const hb = fs.readdirSync(path.join(storage, 'heartbeats'));
  assert(hb.length > 0, 'heartbeat written');
  log.push('heartbeat ok');

  // Modes and values stay in sync both ways, out-of-range values are clamped.
  const cfg = () => vscode.workspace.getConfiguration('pushpug');
  const waitFor = async (fn, what) => {
    for (let i = 0; i < 40; i++) {
      if (fn()) return;
      await sleep(100);
    }
    throw new Error('ASSERT: ' + what);
  };
  const G = vscode.ConfigurationTarget.Global;
  await cfg().update('mode', 'fast', G);
  await waitFor(() => cfg().get('checkIntervalSeconds') === 10 && cfg().get('background.intervalSeconds') === 60, 'fast preset fills in its values');
  await cfg().update('checkIntervalSeconds', 45, G);
  await waitFor(() => cfg().get('mode') === 'custom', 'editing a value switches to custom');
  await cfg().update('checkIntervalSeconds', 5, G);
  await waitFor(() => cfg().get('checkIntervalSeconds') === 10, 'out-of-range value clamped to 10');
  await cfg().update('mode', 'batterySaver', G);
  await waitFor(() => cfg().get('checkIntervalSeconds') === 60, 'battery saver preset');
  log.push('modes ok');
  // Written a moment after the last of the preset's values is saved.
  const workerFrequency = () => JSON.parse(fs.readFileSync(path.join(storage, 'config.json'), 'utf8')).frequency;
  await waitFor(() => workerFrequency()?.backgroundSeconds === 300, 'config.json has the new background interval');
  log.push('worker config ok');

  await vscode.commands.executeCommand('pushpug.openSettings');
  await sleep(800);
  const tabs2 = vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => t.label));
  assert(tabs2.some((l) => /PushPug Settings|ตั้งค่า PushPug/.test(l)), 'settings page opened: ' + tabs2.join(','));
  log.push('settings page ok');

  fs.writeFileSync(process.env.PUSHPUG_SMOKE_RESULT, JSON.stringify({ ok: true, log }));
}
