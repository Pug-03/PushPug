// Stand-in for the `vscode` module in tests (aliased in scripts/build.mjs).
// Only what the tested files touch; every message shown is recorded in `shown`.
class EventEmitter {
  constructor() {
    this.listeners = new Set();
    this.event = (f) => {
      this.listeners.add(f);
      return { dispose: () => this.listeners.delete(f) };
    };
  }
  fire(x) {
    for (const f of [...this.listeners]) f(x);
  }
  dispose() {
    this.listeners.clear();
  }
}
const nothing = () => ({ dispose() {} });
const defaults = Object.assign({}, ...[].concat(require('../package.json').contributes.configuration).map((g) => g.properties));
/** User settings. `delay`: ms per write, `fail`: every write is refused with this message. */
const config = { store: { 'pushpug.language': 'en' }, delay: 0, fail: null, changed: new EventEmitter() };
/** Every webview panel opened: what was posted to it, and `receive` to speak as the page. */
const panels = [];
function createWebviewPanel() {
  const closed = new EventEmitter();
  const receive = new EventEmitter();
  const webview = { html: '', cspSource: 'x', asWebviewUri: (u) => u, postMessage: async (m) => panel.posted.push(m), onDidReceiveMessage: receive.event };
  const panel = { webview, posted: [], receive: (m) => receive.fire(m), reveal() {}, onDidDispose: closed.event, dispose: () => closed.fire() };
  panels.push(panel);
  return panel;
}
const shown = [];
const commandsRun = [];
/** Tests replace these to script answers and failures. */
const hooks = { answer: () => undefined, openText: async () => undefined, command: async () => undefined, pick: async () => undefined, input: async () => undefined };
const show = (level) => async (text, ...rest) => {
  shown.push({ level, text });
  return hooks.answer(text, rest.filter((r) => typeof r === 'string'));
};

module.exports = {
  EventEmitter,
  Disposable: class {
    constructor(fn) {
      this.dispose = fn;
    }
  },
  shown,
  commandsRun,
  hooks,
  config,
  panels,
  defaults,
  StatusBarAlignment: { Left: 1 },
  ViewColumn: { Active: 1 },
  ProgressLocation: { Notification: 1 },
  ThemeColor: class {},
  MarkdownString: class {
    appendMarkdown() {}
  },
  authentication: { getSession: async () => undefined, onDidChangeSessions: nothing },
  Uri: { file: (p) => ({ scheme: 'file', fsPath: p }), joinPath: (b, ...p) => ({ fsPath: [b.fsPath, ...p].join('/'), toString: () => p.join('/') }), parse: (u) => ({ toString: () => u }) },
  env: { language: 'en', uriScheme: 'vscode', openExternal: async () => true },
  ConfigurationTarget: { Global: 1 },
  workspace: {
    workspaceFolders: [],
    onDidChangeWorkspaceFolders: nothing,
    onDidChangeConfiguration: config.changed.event,
    getConfiguration: (section) => {
      const now = { ...config.store };
      return {
        get: (key, fallback) => now[`${section}.${key}`] ?? defaults[`${section}.${key}`]?.default ?? fallback,
        inspect: (key) => ({ globalValue: now[`${section}.${key}`] }),
        update: async (key, value) => {
          await new Promise((r) => setTimeout(r, config.delay));
          if (config.fail) throw new Error(config.fail);
          const id = `${section}.${key}`;
          if (value === undefined) delete config.store[id];
          else config.store[id] = value;
          config.changed.fire({ affectsConfiguration: (s) => id === s || id.startsWith(`${s}.`) });
        },
      };
    },
  },
  window: {
    state: { focused: true },
    onDidChangeWindowState: nothing,
    showInformationMessage: show('info'),
    showWarningMessage: show('warning'),
    showErrorMessage: show('error'),
    showQuickPick: (items) => hooks.pick(items),
    showInputBox: (options) => hooks.input(options),
    createWebviewPanel,
    createStatusBarItem: () => ({ visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() {} }),
    setStatusBarMessage: nothing,
    onDidCloseTerminal: nothing,
    withProgress: (_options, run) => run(),
    showTextDocument: (uri) => hooks.openText(uri),
  },
  commands: {
    executeCommand: async (id, ...args) => {
      commandsRun.push({ id, args });
      return hooks.command(id, ...args);
    },
  },
  extensions: { getExtension: () => undefined },
};
