<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/sit.png">
    <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/hero-dark.gif">
    <img src="docs/mascot/readme/hero-light.gif" width="150" height="150" alt="Pug, the PushPug mascot, breathing and blinking">
  </picture>
</p>

<h1 align="center">PushPug</h1>

<p align="center">
  <b>Know the moment a teammate pushes. Pull their code in with one click. Never lose your work.</b>
</p>

<p align="center">
  <a href="https://github.com/Pug-03/PushPug/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Pug-03/PushPug/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="VS Code 1.90+" src="https://img.shields.io/badge/VS%20Code-1.90%2B-0b7a6b">
  <img alt="macOS · Windows · Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-supported-1f9e89">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-ff7a59">
</p>

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#features">Features</a> ·
  <a href="#what-it-works-with">What it works with</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-to-use-it">How to use it</a> ·
  <a href="#pugs-faces">Pug's faces</a> ·
  <a href="#installation-guide">Installation guide</a> ·
  <a href="#what-youll-see-and-what-to-do">What you'll see</a> ·
  <a href="#settings">Settings</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

---

## What it does

You're building something with friends on GitHub. Someone pushes, you don't notice, you keep working on old
code — and when you finally push, everything conflicts.

**PushPug watches the remote for you.** The moment a teammate pushes, it tells you who pushed what, warns you
if they touched a file you're editing, and pulls their code in with one click — your uncommitted work is set
aside and put back afterwards. When something does go wrong, it explains it in plain words and shows you how
to fix it. It's made for people who are new to Git, and for everyone who'd rather not think about it.

## Features

| Feature | What you get | How to use it |
|---|---|---|
| **Know the moment they push** | An alert in VS Code or a desktop notification saying who pushed what. The status bar turns yellow, and **Same file as you** warns you when they changed a file you're editing | Nothing to do: it's on from the start. Alerts while VS Code is closed are a choice in the setup wizard (macOS, Windows) |
| **Pull in one click, lose nothing** | Their commits come in; your uncommitted work is set aside first and put back afterwards | Press **Pull in changes** in the alert, the status bar or My Team |
| **Undo** | Changed your mind? Everything goes back as it was: commits, staged and unstaged changes, new files. A pull that stopped at a conflict can be cancelled the same way | Press **Undo** on the card, or run **PushPug: Undo Last Merge**, within 10 minutes. At a conflict: **Cancel the pull** |
| **Conflicts explained** | The files that clash, what happened in plain words, and the buttons to fix it. Images and other binary files get **Use mine** or **Use teammate's** | Open **My Team** and press **Fix** next to each file, then **Finish merge** |
| **Save & send in one click** | Pug writes a commit message for what you changed ("Update app.ts and login.ts"), commits everything and pushes it. New files that look like passwords or keys (`.env`, `id_rsa`, `*.pem`) are left out unless you say otherwise | Press **Save & send** in My Team, or run **PushPug: Save My Work and Send** |
| **Push without surprises** | PushPug checks the remote first, so your push never runs into new code you haven't seen | Run **PushPug: Push (Check First)** |
| **Test results from GitHub and GitLab** | A badge on the latest commits, yours and your teammates': running, passed or failed, from GitHub Actions or GitLab CI pipelines. **Why did it fail?** shows the end of the log | GitHub: press **Sign in with GitHub** in the setup wizard. GitLab: press **Sign in to GitLab** in **PushPug Settings → GitHub & GitLab** (or run **PushPug: Sign In to GitLab**) |
| **Pull requests made easy** | A branch for each task, a pull request (a merge request on GitLab) in one click, and a heads-up when it's merged or conflicts with main | Run **PushPug: Start New Task**, then press **Send for review** |
| **Your way to main** | Push straight to `main`, or always go through a pull request; each teammate picks their own | **PushPug Settings → GitHub & GitLab** |
| **Fast or frugal** | Checks every 10 s, 30 s or 60 s (battery saver), plus do-not-disturb hours and **Mute 1 hour** | **PushPug Settings**, or run **PushPug: Switch Check Mode** |
| **New versions** | Pug tells you about an update and installs it in one click | Automatic, or run **PushPug: Check for Updates** |
| **English and Thai** | Every screen, alert and message in either language | Pick it in the setup wizard |

## What it works with

| | Works with |
|---|---|
| **Computers** | macOS, Windows and Linux |
| **Editors** | VS Code 1.90 or newer; also Cursor, VSCodium and Windsurf (from Open VSX) |
| **Git hosts** | Watching, pulling, pushing, undo and conflict help work with any Git remote: GitHub, GitLab, Bitbucket or your own server. Test results and pull requests work on GitHub and GitLab (gitlab.com or your company's GitLab server) |
| **Languages** | English and Thai (ภาษาไทย) |
| **Projects** | One project or several at once (a multi-root workspace) |
| **Conflicts** | Text files, plus images and other binary files (**Use mine** or **Use teammate's**). On macOS and Windows, PushPug also stops a pull that would bring in two files whose names differ only in upper or lower case |
| **Alerts while VS Code is closed** | macOS and Windows (not Linux) |

Not supported: virtual workspaces (a repository opened straight from the web) and Restricted Mode, which PushPug
needs you to leave by trusting the folder. Conflicts inside a Git submodule are left for you to settle.

---

## Quick start

Already have VS Code 1.90+ and Git?

1. Download `pushpug-….vsix` from the [latest release](https://github.com/Pug-03/PushPug/releases/latest).
2. In VS Code press `⇧⌘P` / `Ctrl+Shift+P`, run **Extensions: Install from VSIX…** and pick the file.
3. Follow the setup wizard, then open a project that's on GitHub (or any other Git remote).

From then on:

| You want to… | Do this |
|---|---|
| get your teammates' code | **Pull in changes**, in the alert, the status bar or My Team |
| take that back | **Undo**, within 10 minutes |
| save and send your work | **Save & send** in My Team (or **PushPug: Save My Work and Send**) |
| send your commits | **PushPug: Push (Check First)** |
| start something on its own branch | **PushPug: Start New Task**, then **Send for review** |
| fix a conflict | open **My Team**: it lists the files and what to press ([details](#what-youll-see-and-what-to-do)) |

New to all this? The guide below goes one click at a time.


## How to use it

### The first time (about 2 minutes)

1. **Install PushPug**: see [Quick start](#quick-start), or the step-by-step [Installation guide](#installation-guide).
2. **Answer the setup wizard**: language, alerts, how often to check and GitHub. You can change every answer later.
   On GitLab? Press **Sign in to GitLab** in **PushPug Settings → GitHub & GitLab** too, for pipeline results and
   merge requests.
3. **Open your project**: **File → Open Folder…**, and choose **Yes** when VS Code asks whether you trust it.
4. **Click the paw icon** in the bar on the left to open **My Team**. **Up to date** at the bottom left means PushPug
   is watching.

### Every day

Pug shows you where things stand, so a glance is enough.

<table>
<tr><th width="70">Pug</th><th>What's happening</th><th>What you do</th></tr>
<tr>
<td align="center"><img src="docs/mascot/still/sleep.png" width="56" alt="Pug napping"></td>
<td>You have all of your team's code</td>
<td>Nothing: keep coding</td>
</tr>
<tr>
<td align="center"><img src="docs/mascot/still/alert.png" width="56" alt="Pug barking"></td>
<td>A teammate pushed. You get an alert and the status bar turns yellow</td>
<td>Press <b>Pull in changes</b>. The sooner you pull, the smaller any conflict</td>
</tr>
<tr>
<td align="center"><img src="docs/mascot/still/merge.png" width="56" alt="Pug tugging a rope"></td>
<td>Their code is coming in; your own work is kept safe</td>
<td>Wait a second</td>
</tr>
<tr>
<td align="center"><img src="docs/mascot/still/success.png" width="56" alt="Pug cheering"></td>
<td>Merged. Your work is all still there</td>
<td>Carry on, or press <b>Undo</b> within 10 minutes</td>
</tr>
<tr>
<td align="center"><img src="docs/mascot/still/conflict.png" width="56" alt="Pug puzzled"></td>
<td>A conflict: you and a teammate changed the same lines</td>
<td>In <b>My Team</b>, press <b>Fix</b> next to each file, then <b>Finish merge</b>
(<a href="#what-youll-see-and-what-to-do">step by step</a>). Or press <b>Cancel the pull</b> to start over</td>
</tr>
<tr>
<td align="center"><img src="docs/mascot/still/check.png" width="56" alt="Pug sniffing"></td>
<td>You've finished something and want to share it</td>
<td>Press <b>Save &amp; send</b> in My Team: Pug writes the commit message, you press Enter, and it's committed and
pushed. Or start with <b>PushPug: Start New Task</b> and press <b>Send for review</b> when you're done</td>
</tr>
<tr>
<td align="center"><img src="docs/mascot/still/pass.png" width="56" alt="Pug winking"></td>
<td>GitHub tested your commit and it passed (when a test fails, Pug cries)</td>
<td>Nothing. If it failed, press <b>Why did it fail?</b></td>
</tr>
</table>

Every screen is explained, with a picture, in [What you'll see, and what to do](#what-youll-see-and-what-to-do).

## Pug's faces

Pug lives in My Team, the setup wizard and PushPug Settings, and its face changes with what's going on.
<!-- Each row has its own tbody: GitHub shades every second row of a table, which would show behind the GIFs. -->

<table>
<tbody>
<tr>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/sleep.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/sleep-dark.gif">
  <img src="docs/mascot/readme/sleep-light.gif" width="96" height="96" alt="Pug napping">
</picture><br>
<b>Napping</b><br>
<sub>You're up to date: nothing new from the team</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/alert.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/alert-dark.gif">
  <img src="docs/mascot/readme/alert-light.gif" width="96" height="96" alt="Pug barking">
</picture><br>
<b>Barking</b><br>
<sub>A teammate pushed new code</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/merge.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/merge-dark.gif">
  <img src="docs/mascot/readme/merge-light.gif" width="96" height="96" alt="Pug tugging">
</picture><br>
<b>Tugging</b><br>
<sub>Pulling their code in</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/success.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/success-dark.gif">
  <img src="docs/mascot/readme/success-light.gif" width="96" height="96" alt="Pug cheering">
</picture><br>
<b>Cheering</b><br>
<sub>Merged, or the setup is done</sub>
</td>
</tr>
</tbody>
<tbody>
<tr>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/conflict.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/conflict-dark.gif">
  <img src="docs/mascot/readme/conflict-light.gif" width="96" height="96" alt="Pug puzzled">
</picture><br>
<b>Puzzled</b><br>
<sub>A conflict to fix, or no branch checked out</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/pass.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/pass-dark.gif">
  <img src="docs/mascot/readme/pass-light.gif" width="96" height="96" alt="Pug winking">
</picture><br>
<b>Winking</b><br>
<sub>Every conflict is fixed, or GitHub's tests passed</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/fail.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/fail-dark.gif">
  <img src="docs/mascot/readme/fail-light.gif" width="96" height="96" alt="Pug crying">
</picture><br>
<b>Crying</b><br>
<sub>Something went wrong, or GitHub's tests failed</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/check.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/check-dark.gif">
  <img src="docs/mascot/readme/check-light.gif" width="96" height="96" alt="Pug sniffing">
</picture><br>
<b>Sniffing</b><br>
<sub>Checking, tests still running, or a branch not on GitHub yet</sub>
</td>
</tr>
</tbody>
<tbody>
<tr>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/welcome.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/welcome-dark.gif">
  <img src="docs/mascot/readme/welcome-light.gif" width="96" height="96" alt="Pug waving">
</picture><br>
<b>Waving</b><br>
<sub>No project open yet, and the start of the setup wizard</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/sit.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/sit-dark.gif">
  <img src="docs/mascot/readme/sit-light.gif" width="96" height="96" alt="Pug sitting">
</picture><br>
<b>Sitting</b><br>
<sub>At rest in PushPug Settings</sub>
</td>
<td align="center" valign="top" width="25%">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/mascot/still/love.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mascot/readme/love-dark.gif">
  <img src="docs/mascot/readme/love-light.gif" width="96" height="96" alt="Pug in love">
</picture><br>
<b>In love</b><br>
<sub>Poke Pug five times in a row</sub>
</td>
</tr>
</tbody>
</table>

---

## Installation guide

This guide goes one click at a time. The pictures are drawings of the screens you'll see; the red numbers in each
picture match the numbered steps under it. Pick **one** way to install (Part A, B or C), then follow the setup
wizard (G). At its **Test** step, do the part for your computer (D, E or F).

| Part | What it covers | Who needs it |
|---|---|---|
| [Before you start](#before-you-start) | VS Code and Git | everyone |
| [A. Install from GitHub](#a-install-from-github-the-vsix-file) | download the `.vsix` file and install it | everyone, until PushPug is on the Marketplace |
| [B. Install from the Marketplace](#b-install-from-the-marketplace-or-open-vsx) | search and press Install | once it's published |
| [C. Build it yourself](#c-build-it-yourself-from-the-source-code) | from the source code | developers |
| [D. macOS setup](#d-macos-setup) | notifications with buttons | Mac users |
| [E. Windows setup](#e-windows-setup) | turn on notifications | Windows users |
| [F. Linux setup](#f-linux-setup) | `notify-send` | Linux users |
| [G. The setup wizard](#g-the-setup-wizard) | language, alerts, how often to check, GitHub | everyone |
| [H. Open your project](#h-open-your-project) | where to find PushPug | everyone |
| [Update or uninstall](#update-or-uninstall) | newer versions, removing it | later |

### Before you start

You need two programs. Check them first:

1. **Visual Studio Code, version 1.90 or newer.**
   - Don't have it? Download it from [code.visualstudio.com](https://code.visualstudio.com) and install it.
   - Check the version: on macOS open the menu **Code → About Visual Studio Code**; on Windows and Linux open
     **Help → About**. The first line says the version, e.g. `Version: 1.95.3`.
   - Too old? Open **Code → Check for Updates…** (macOS) or **Help → Check for Updates…** (Windows / Linux).
2. **Git.**
   - Check it: open a terminal (in VS Code: **Terminal → New Terminal**) and type `git --version`, then press
     Enter. If you see something like `git version 2.44.0`, you're done.
   - If you see *command not found*: on macOS run `xcode-select --install` and press **Install** in the window
     that opens; on Windows download it from [git-scm.com](https://git-scm.com/download/win) and keep every
     default in the installer; on Linux use your package manager (e.g. `sudo apt install git`).
   - Restart VS Code after installing Git.

### A. Install from GitHub (the `.vsix` file)

A `.vsix` file is a VS Code extension packed into one file. You download it once and give it to VS Code.

**A1. Open the releases.** Go to [github.com/Pug-03/PushPug](https://github.com/Pug-03/PushPug). On the right side
of the page, under **About**, click **Releases** **(1)**. Or go straight to the
[latest release](https://github.com/Pug-03/PushPug/releases/latest).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/gh-releases-link-dark.png">
    <img src="docs/guide/gh-releases-link-light.png" width="760" alt="GitHub repository page with the Releases link on the right highlighted as step 1">
  </picture>
</p>

**A2. Download the file.** Scroll down to **Assets** and click **`pushpug-x.y.z.vsix`** **(2)** (`x.y.z` is the
version, e.g. `pushpug-1.0.0.vsix`). Don't take *Source code (zip)* — that's the source, not the extension.

The file lands in your **Downloads** folder. If your browser says *"This type of file isn't commonly
downloaded"*, choose **Keep**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/gh-assets-dark.png">
    <img src="docs/guide/gh-assets-light.png" width="760" alt="GitHub release page with the .vsix file under Assets highlighted as step 2">
  </picture>
</p>

**A3. Open the Extensions view.** In VS Code, click the **Extensions** icon (four squares) in the bar on the far
left **(3)**. Shortcut: `⇧⌘X` on macOS, `Ctrl+Shift+X` on Windows / Linux.

**A4. Open the menu.** At the top of the Extensions panel, click **`…`** (*Views and More Actions*) **(4)**.

**A5. Choose Install from VSIX.** In the menu, click **Install from VSIX…** **(5)**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/vsc-install-vsix-dark.png">
    <img src="docs/guide/vsc-install-vsix-light.png" width="760" alt="VS Code: Extensions icon (3), the … menu (4) and Install from VSIX (5)">
  </picture>
</p>

<details>
<summary><b>Can't find the <code>…</code> menu? Use the Command Palette instead</b></summary>
<br>

Press `⇧⌘P` (macOS) or `Ctrl+Shift+P` (Windows / Linux), type `Install from VSIX` **(1)** and press Enter on
**Extensions: Install from VSIX…** **(2)**. Then carry on with A6.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/vsc-palette-vsix-dark.png">
    <img src="docs/guide/vsc-palette-vsix-light.png" width="760" alt="Command Palette with Extensions: Install from VSIX selected">
  </picture>
</p>

</details>

**A6. Pick the file.** A file window opens. Go to **Downloads** and click **`pushpug-x.y.z.vsix`** **(6)**.

**A7. Install.** Click **Install** **(7)**. (On Windows the window looks different, but the button is also
called **Install**.)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/pick-vsix-dark.png">
    <img src="docs/guide/pick-vsix-light.png" width="760" alt="File window with the .vsix file selected (6) and the Install button (7)">
  </picture>
</p>

**A8. Check it worked.** After a few seconds:

- the paw icon appears in the bar on the left **(8)** — that's PushPug;
- a message starting *Completed installing extension* shows at the bottom right **(9)**;
- the setup wizard opens by itself. Go to [G. The setup wizard](#g-the-setup-wizard) ; at its **Test** step, do D, E or
  F for your computer if you want desktop notifications.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/vsc-installed-dark.png">
    <img src="docs/guide/vsc-installed-light.png" width="760" alt="VS Code after installing: paw icon in the Activity Bar (8) and the completed message (9)">
  </picture>
</p>

You can delete the `.vsix` file from Downloads now; VS Code keeps its own copy.

### B. Install from the Marketplace or Open VSX

*Available once PushPug is published. Until then, use A.*

1. Click the **Extensions** icon on the left **(1)**.
2. Type **PushPug** in the search box at the top **(2)**.
3. Click **Install** next to PushPug **(3)**. Updates then install by themselves.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/vsc-marketplace-dark.png">
    <img src="docs/guide/vsc-marketplace-light.png" width="760" alt="Extensions view: search for PushPug and press Install">
  </picture>
</p>

Cursor, VSCodium and Windsurf use **Open VSX** — search the same way in their Extensions view.

### C. Build it yourself from the source code

Needs [Node.js](https://nodejs.org) 20 or newer (check with `node --version`).

```bash
git clone https://github.com/Pug-03/PushPug.git
cd PushPug
npm install
npm run package          # creates pushpug-x.y.z.vsix in this folder
```

Then install that `.vsix` file as in **A3–A8**; in A6 pick it from the `PushPug` folder instead of Downloads.

### D. macOS setup

PushPug works without this part, but alerts then have no buttons and disappear after a few seconds.

**D1. Install alerter** — a small free helper that gives alerts a **Pull in changes** button and keeps them on
screen until you click. The easiest way: in the setup wizard's **Test** step, press **Install alerter**. Or open
**Terminal** and run:

```bash
brew install vjeantet/tap/alerter
```

If it says `brew: command not found`, install Homebrew first from [brew.sh](https://brew.sh) (copy the one line
on that page into Terminal), then run the command above again.

**D2. Let it show alerts and keep them on screen.** Send one test notification first (wizard **Test** step →
**Send test notification**), so PushPug's alerts appear in the list. Then:

1. Open **System Settings** (Apple menu ) and click **Notifications** in the sidebar **(1)**.
2. Find **alerter** or **Visual Studio Code** in the app list and click it (**Script Editor** if you skipped D1).
   Turn on **Allow notifications** **(2)**.
3. Under the alert style, choose **Persistent** **(3)** so alerts stay until you click them.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/mac-notifications-dark.png">
    <img src="docs/guide/mac-notifications-light.png" width="760" alt="macOS System Settings: Notifications (1), Allow notifications (2), Persistent (3)">
  </picture>
</p>

**D3. (Optional) GitHub or GitLab test results while VS Code is closed** — install the GitHub CLI and sign in once:

```bash
brew install gh && gh auth login
```

Answer the questions with the arrow keys and Enter: **GitHub.com → HTTPS → Login with a web browser**, then paste
the code shown into the page that opens.

On GitLab, do the same with the GitLab CLI (for your company's server, add `--hostname git.example.com`):

```bash
brew install glab && glab auth login
```

If you turn on **alerts while VS Code is closed**, macOS shows a one-time *"Background item added"* notice —
that's PushPug's small LaunchAgent. Turning the option off removes it.

### E. Windows setup

Notifications with **Pull in changes** / **Later** buttons work out of the box. If you don't see them:

1. Open **Start → Settings → System → Notifications** and turn **Notifications** **On** **(1)**.
2. Turn **Do not disturb** **Off** **(2)** (on some versions it's under **Focus**).
3. Scroll to *Notifications from apps and other senders* and turn **Visual Studio Code** **On** **(3)**. Turn on
   **Windows PowerShell** too if it's listed: PushPug uses it when Windows won't show alerts under VS Code's name.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/win-notifications-dark.png">
    <img src="docs/guide/win-notifications-light.png" width="760" alt="Windows Settings: Notifications on (1), Do not disturb off (2), Visual Studio Code on (3)">
  </picture>
</p>

**(Optional) GitHub or GitLab test results while VS Code is closed** — open **PowerShell** and run:

```powershell
winget install --id GitHub.cli
gh auth login
```

Close and reopen PowerShell between the two lines if `gh` isn't found. On GitLab, the same with the GitLab CLI:

```powershell
winget install --id GLab.GLab
glab auth login
```

**Alerts while VS Code is closed** use a hidden Task Scheduler task (*PushPug Watcher*). No console window ever
pops up, and turning the option off deletes the task.

### F. Linux setup

Desktop notifications use `notify-send`. Install it if it's missing:

```bash
sudo apt install libnotify-bin      # Debian, Ubuntu, Mint
sudo dnf install libnotify          # Fedora
sudo pacman -S libnotify            # Arch
```

Check it with `notify-send "Hello"` — a notification should pop up. Alerts while VS Code is closed aren't
available on Linux; everything else works.

### G. The setup wizard

The wizard opens by itself right after installing. To open it again later: press `⇧⌘P` / `Ctrl+Shift+P` and run
**PushPug: Run Setup Again**. Every step can be skipped and changed later in **PushPug Settings**.

| Step | What to do |
|---|---|
| **1. Welcome** | press **Let's go** (or **Skip setup** to keep the defaults) |
| **2. Language** | Thai or English |
| **3. Theme** | light, dark, or match VS Code |
| **4. Notifications** | where alerts appear: in VS Code, on your desktop, even when VS Code is closed; do-not-disturb hours |
| **5. How often to check** | Fastest, Balanced (good for most people), Battery saver or Custom |
| **6. GitHub** | press **Sign in with GitHub** to see test results; VS Code asks to allow it — press **Allow** |
| **7. Test** | press **Send test notification**; one should pop up. On a Mac, install alerter here (D1) |
| **8. Done** | press **Start using PushPug** |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/wizard-1-welcome-dark.png">
    <img src="docs/screenshots/en/wizard-1-welcome-light.png" width="400" alt="Setup wizard: welcome">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/wizard-5-frequency-dark.png">
    <img src="docs/screenshots/en/wizard-5-frequency-light.png" width="400" alt="Setup wizard: how often to check">
  </picture>
</p>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/wizard-6-github-dark.png">
    <img src="docs/screenshots/en/wizard-6-github-light.png" width="400" alt="Setup wizard: GitHub test results">
  </picture>
</p>

### H. Open your project

1. Open a folder that's a git repository: **File → Open Folder…**, or clone one with **Source Control → Clone
   Repository**. If VS Code asks whether you trust the authors, choose **Yes**: PushPug runs Git in the folder, so it
   stays off in folders you don't trust.
2. Click the **paw icon** in the bar on the left **(1)** to open **My Team**.
3. Look at the **status bar** at the bottom left **(2)**. **Up to date** means PushPug is watching and you have
   everything. That's all — the next section shows every screen you'll meet and what to do.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/vsc-first-run-dark.png">
    <img src="docs/guide/vsc-first-run-light.png" width="760" alt="VS Code with a project open: paw icon (1) and Up to date in the status bar (2)">
  </picture>
</p>

### Update or uninstall

**Which version do I have?** Open the Extensions view and click **PushPug**. The version is next to the name
**(1)**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/vsc-version-dark.png">
    <img src="docs/guide/vsc-version-light.png" width="760" alt="PushPug extension page: version (1) and Uninstall (2)">
  </picture>
</p>

**Update:**

| You installed it… | To update |
|---|---|
| **from the Marketplace / Open VSX** (B) | Nothing to do — VS Code updates it by itself. |
| **from a `.vsix` file** (A) | PushPug looks for a new version once a day and tells you: press **Install update**, then **Reload now**. To look right away, run **PushPug: Check for Updates**. Your settings stay. (By hand: download the newer `.vsix` from [Releases](https://github.com/Pug-03/PushPug/releases/latest) and install it the same way as in A3–A7, then **Developer: Reload Window**.) |
| **by building it** (C) | In the `PushPug` folder: `git pull`, `npm install`, `npm run package`, then install the new `.vsix`. |

**Get an e-mail when there's a new version:** on the [GitHub page](https://github.com/Pug-03/PushPug) click
**Watch** **(1)** → **Custom** **(2)** → tick **Releases** **(3)** → **Apply** **(4)**. You need to be signed in
to GitHub.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/gh-watch-releases-dark.png">
    <img src="docs/guide/gh-watch-releases-light.png" width="760" alt="GitHub Watch menu: Custom, Releases ticked, Apply">
  </picture>
</p>

**Uninstall:** on the PushPug extension page click **Uninstall** **(2)** in the picture above, then **Developer:
Reload Window**. The background task (if you turned it on) is removed with it.


---

## What you'll see, and what to do

Every situation has its own screen in **My Team**, and Pug's face matches it.

<table>
<tr><td colspan="2"><h3>You're up to date</h3></td></tr>
<tr>
<td width="240" valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-upToDate-dark.png">
  <img src="docs/screenshots/en/team-upToDate-light.png" width="230" alt="Up to date">
</picture>
</td>
<td valign="top">

**What it means:** you have everything your teammates pushed. The status bar shows **Up to date**.

**What to do:** nothing — keep coding. PushPug keeps checking in the background.

</td>
</tr>

<tr><td colspan="2"><h3>Files not sent yet</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-save-dark.png">
  <img src="docs/screenshots/en/team-save-light.png" width="230" alt="Three files not sent yet, with Save and send">
</picture>
</td>
<td valign="top">

**What it means:** you changed files that aren't committed and pushed yet.

**What to do:** press **Save & send** when you're ready. Pug suggests a commit message from the files you changed
(*Update app.ts and login.ts*, *Add 3 files in src/pages*); change it if you like and press Enter. PushPug commits
every change (new files too, not ignored ones) and pushes the way **Push (Check First)** does. A new file that looks
like a password or key is left out unless you press **Send them anyway**.

</td>
</tr>

<tr><td colspan="2"><h3>A teammate pushed</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-behind-dark.png">
  <img src="docs/screenshots/en/team-behind-light.png" width="230" alt="A teammate pushed 3 commits">
</picture>
</td>
<td valign="top">

**What it means:** there are new commits on the remote. You get an alert, the status bar turns yellow
(**3 new from your team**), and new commits are marked **New** in the timeline. **Same file as you** means
they changed a file you're editing too.

**What to do:** press **Pull in changes** (in the alert, the status bar or here). The sooner you pull, the
smaller any conflict will be.

</td>
</tr>

<tr><td colspan="2"><h3>Pulling in their code</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-pulling-dark.png">
  <img src="docs/screenshots/en/team-pulling-light.png" width="230" alt="Pulling">
</picture>
</td>
<td valign="top">

**What it means:** PushPug is merging their commits. Your uncommitted work is set aside safely while it runs.

**What to do:** wait a second.

</td>
</tr>

<tr><td colspan="2"><h3>Merged</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-success-dark.png">
  <img src="docs/screenshots/en/team-success-light.png" width="230" alt="Merged">
</picture>
<br>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-undo-dark.png">
  <img src="docs/screenshots/en/team-undo-light.png" width="230" alt="Undo the last merge">
</picture>
</td>
<td valign="top">

**What it means:** their commits are in, and your own work is all still there.

**What to do:** carry on. Changed your mind? Press **Undo** on the card (or run **PushPug: Undo Last Merge**)
within 10 minutes: everything goes back exactly as it was — commits, staged and unstaged changes, new files.
If you've committed, edited or switched branches since, PushPug won't undo and tells you why, so nothing of yours is lost.
Undo is for pulls that merged without conflicts, and only until VS Code is reloaded.

</td>
</tr>

<tr><td colspan="2"><h3>Conflict: your commits and theirs changed the same lines</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-conflictMerge-dark.png">
  <img src="docs/screenshots/en/team-conflictMerge-light.png" width="230" alt="Merge conflict">
</picture>
</td>
<td valign="top">

**What it means:** Git can't decide which version to keep. The status bar turns red (**Conflicts to fix**).

**What to do:**
1. Press **Fix** next to a file (or **Open Merge Editor**).
2. In the editor choose **Accept Current** (*your* version), **Accept Incoming** (*your teammate's*) or
   **Accept Both** (**Accept Combination** in the Merge Editor) for each conflict — the card under the files explains
   them.
3. In the Merge Editor press **Complete Merge**, which saves and stages the file. In the normal editor, save the file
   and **stage** it (＋ in Source Control).
4. When every file is done, press **Finish merge**.

**Rather start over?** Press **Cancel the pull** under the files (or run **PushPug: Undo Last Merge**): everything goes
back to how it was before the pull, uncommitted work included. If you already edited one of the files, PushPug asks
first; if you changed other files since, it cancels nothing.

</td>
</tr>

<tr><td colspan="2"><h3>Conflict: their code overlaps work you haven't committed</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-conflictAutostash-dark.png">
  <img src="docs/screenshots/en/team-conflictAutostash-light.png" width="230" alt="Conflict with uncommitted work">
</picture>
</td>
<td valign="top">

**What it means:** their code is already in; putting your uncommitted work back on top of it clashed. A backup
of your work is kept until you're done.

**What to do:** fix each file the same way — but here **Current** is your teammate's code and **Incoming** is
*your* uncommitted work (PushPug's help card says so). Then **stage** the files (＋ in Source Control).
PushPug removes the backup by itself. If you kept your teammate's version of any file, the backup stays in case you
want your work back (`git stash list` shows it as *autostash*). Or press **Cancel the pull** to start over, as above.

</td>
</tr>

<tr><td colspan="2"><h3>Conflict: an image, .DS_Store, or a file one of you deleted</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-conflictBinary-dark.png">
  <img src="docs/screenshots/en/team-conflictBinary-light.png" width="230" alt="Conflict in binary files, with Use mine and Use teammate's">
</picture>
</td>
<td valign="top">

**What it means:** these files can't be merged line by line, so one whole version has to win.

**What to do:** press **Use mine** or **Use teammate's** next to each file. PushPug keeps that version and stages
it; if My Team then shows **Finish merge**, press that. If that side deleted the file, the button says **(delete)**. During a cherry-pick or revert Git doesn't say
whose version is whose, so the buttons read **Use current** and **Use incoming**.

**.DS_Store** is a file macOS makes by itself, and nobody needs it in Git. **Stop tracking .DS_Store** (it asks first)
adds it to `.gitignore` and leaves the file on your computer. Nothing is committed for you.

</td>
</tr>

<tr><td colspan="2"><h3>Every conflict fixed</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-mergeReady-dark.png">
  <img src="docs/screenshots/en/team-mergeReady-light.png" width="230" alt="All conflicts fixed">
</picture>
</td>
<td valign="top">

**What it means:** all files are resolved, but the merge isn't saved yet.

**What to do:** press **Finish merge**.

</td>
</tr>

<tr><td colspan="2"><h3>Test results on GitHub or GitLab</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-checks-dark.png">
  <img src="docs/screenshots/en/team-checks-light.png" width="230" alt="GitHub checks with the failing step and its log">
</picture>
</td>
<td valign="top">

**What it means:** each recent commit has a badge — a spinning circle while tests run, a tick and **4/4** when all passed, a cross and **3/4** when something
failed. The status bar shows the same for the latest commit. You're told when your push passes or fails, and
when a teammate's push you haven't pulled yet fails you get *“maybe don't pull it yet”* with **See what broke · Pull anyway · Later**
(and a heads-up once it's fixed). Skipped, neutral and cancelled checks don't count as failures.

**What to do:** click a badge to see every check. On a failed one press **Why did it fail?** for the failing
step, the last 30 lines of its log, a hint in plain words (failing tests, install, lint, timeout, build) and
**Open in browser**. On GitLab each pipeline job is one check, and the step is the job's name.

*Needs a one-time sign-in: to GitHub (wizard or **PushPug Settings → GitHub & GitLab**), or to GitLab with **Sign in to GitLab** on
the same page (or **PushPug: Sign In to GitLab**), which asks for a personal access token with the `api` scope and opens the page that makes one.*

</td>
</tr>

<tr><td colspan="2"><h3>I couldn't check</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-error-dark.png">
  <img src="docs/screenshots/en/team-error-light.png" width="230" alt="Couldn't check">
</picture>
</td>
<td valign="top">

**What it means:** Git reported a problem — no internet, not signed in to the remote, another git command
running… PushPug says which in plain words and how to fix it.

**What to do:** follow the hint, then press **Try again**. *Show full message* shows Git's original text.

</td>
</tr>

<tr><td colspan="2"><h3>This branch isn't on GitHub yet</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-noUpstream-dark.png">
  <img src="docs/screenshots/en/team-noUpstream-light.png" width="230" alt="Branch not published">
</picture>
</td>
<td valign="top">

**What it means:** your branch only exists on your computer, so there's nothing to watch yet.

**What to do:** press **Publish branch** once. PushPug starts watching it right away.

</td>
</tr>

<tr><td colspan="2"><h3>No project open</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-noRepo-dark.png">
  <img src="docs/screenshots/en/team-noRepo-light.png" width="230" alt="No project open">
</picture>
</td>
<td valign="top">

**What it means:** the open folder isn't a git repository.

**What to do:** press **Open folder** for a project that uses git, or **Clone from GitHub**.

</td>
</tr>

<tr><td colspan="2"><h3>Your push was turned away</h3></td></tr>
<tr>
<td valign="top" align="center">
<img src="docs/mascot/still/alert.png" width="120" alt="">
</td>
<td valign="top">

**What it means:** someone pushed before you, so Git refuses your push until you have their commits.

**What to do:** press **Merge, then push for me** — PushPug pulls their code in and pushes yours. To avoid it
altogether, push with **PushPug: Push (Check First)** (also in the Source Control title bar), which checks the
remote before pushing. VS Code's own **Push** / **Sync** get the same help when they're rejected.

</td>
</tr>
<tr><td colspan="2"><h3>Working with pull requests</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-prOpen-dark.png">
  <img src="docs/screenshots/en/team-prOpen-light.png" width="230" alt="Task branch with an open pull request">
</picture>
</td>
<td valign="top">

**What it means:** many teams don't push to `main` directly. Each task gets its own branch, and the work goes
into `main` through a pull request that the team can look at first. That way two people's work doesn't collide
on `main`.

**What to do:**
1. Run **PushPug: Start New Task** (also in the Source Control `…` menu, or the button in My Team) and type
   a few words about the task. PushPug makes a branch from the latest `main`; uncommitted work comes along.
2. Work and commit as usual.
3. Press **Send for review**. PushPug pushes the branch and opens the pull request on GitHub (using VS Code's
   GitHub sign-in), or the merge request on GitLab (after **PushPug: Sign In to GitLab**). Pressing it again later sends your new commits to the same pull request.
   On GitLab, PushPug uses GitLab's own words too: *merge request !12* where GitHub says *pull request #12*.

PushPug also tells you when a teammate opens a pull request.

</td>
</tr>

<tr><td colspan="2"><h3>Commits on main not pushed yet</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-prUnsent-dark.png">
  <img src="docs/screenshots/en/team-prUnsent-light.png" width="230" alt="Two commits on main not pushed yet, with Push to main and Send as pull request">
</picture>
</td>
<td valign="top">

**What it means:** you have commits on `main` that aren't pushed yet. Some people push straight to `main`;
others send everything as a pull request first. PushPug lets each person choose (PushPug Settings → GitHub & GitLab, or
`pushpug.pullRequests.workflow`):

| Choice | What My Team shows |
|---|---|
| **Ask each time** *(default)* | **Push to main** and **Send as pull request** |
| **Straight to main** | nothing extra: push as usual, no pull request reminders |
| **Always a pull request** | **Send for review** |

**What to do:** press **Push to main**, or **Send as pull request**. Sending moves the commits to a new
branch, puts your `main` back in line with the team's, and opens the pull request. Nothing is lost. If `main`
only accepts pull requests, a push is refused (GitHub says *"Changes must be made through a pull request"*)
and PushPug offers **Send for review instead**. It also asks before pushing a task branch that Git connected to `main`
(that's what `git checkout -b my-task origin/main` does).

</td>
</tr>

<tr><td colspan="2"><h3>Your pull request conflicts with main</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-prConflict-dark.png">
  <img src="docs/screenshots/en/team-prConflict-light.png" width="230" alt="Pull request conflicts with main">
</picture>
</td>
<td valign="top">

**What it means:** someone changed the same lines on `main` after you started.

**What to do:** press **Get the latest main**. PushPug merges `main` into your branch; fix any conflicts the
usual way and press **Finish merge**. Then press **Send new commits** and the pull request is fixed.

</td>
</tr>

<tr><td colspan="2"><h3>Your pull request was merged</h3></td></tr>
<tr>
<td valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/team-prMerged-dark.png">
  <img src="docs/screenshots/en/team-prMerged-light.png" width="230" alt="Pull request merged">
</picture>
</td>
<td valign="top">

**What it means:** your work is in `main`. 🎉

**What to do:** press **Back to main**. PushPug switches to `main`, pulls the latest code, and deletes the
finished branch (only if every commit on it is merged, so nothing gets lost). Then start your next task.

</td>
</tr>

</table>

---

## Settings

Almost everything is in **PushPug Settings** (gear icon in **My Team**, or **PushPug: Open Settings**) and mirrored in
VS Code's Settings — change either, the other follows instantly. `pushpug.pullRequests.enabled`,
`pushpug.pullRequests.notifyTeam` and `pushpug.updates.check` are only in VS Code's Settings.

### How often PushPug checks

| Mode | Checks | Good for |
|---|---|---|
| Fastest | every 10 s | teams pushing all day |
| Balanced *(default)* | every 30 s | most people |
| Battery saver | every 60 s; slows down sooner when you're away or the battery is low | laptops on the go |
| Custom | your values | full control |

Each mode shows what it costs, e.g. *120 checks/hour · ≈ 655 KB/hour*, based on measured `git fetch` sizes.
Switch quickly with **PushPug: Switch Check Mode**.

### Not being disturbed

Set **do-not-disturb hours** (e.g. 22:00–08:00) or run **PushPug: Mute Alerts for 1 Hour** (also a
button on pop-ups about new code). No pop-ups or desktop notifications meanwhile; the status bar keeps updating, and
pushes and pull requests you missed are announced afterwards. Test results aren't: look at the badges in My Team.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/settings-frequency-dark.png">
    <img src="docs/screenshots/en/settings-frequency-light.png" width="420" alt="PushPug Settings: frequency and battery">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/settings-notify-dark.png">
    <img src="docs/screenshots/en/settings-notify-light.png" width="420" alt="PushPug Settings: notifications and do not disturb">
  </picture>
</p>

### All settings

| Setting | Default | |
|---|---|---|
| `pushpug.mode` | `balanced` | `fast`, `balanced`, `batterySaver`, `custom` |
| `pushpug.checkIntervalSeconds` | `30` | while VS Code is open (10–300) |
| `pushpug.background.intervalSeconds` | `120` | while VS Code is closed (60–3600) |
| `pushpug.battery.*` | on | idle / low battery / Low Power Mode slow-downs; plugged in = normal |
| `pushpug.activeHours.*` | off | only check between two times |
| `pushpug.notify.inVSCode` / `.desktop` | on | where alerts appear |
| `pushpug.notify.background` | off | alerts while VS Code is closed (macOS, Windows) |
| `pushpug.notify.sameFileWarning` | on | extra warning for files you're also editing |
| `pushpug.quiet.enabled` / `.start` / `.end` | off · 22:00–08:00 | do-not-disturb hours |
| `pushpug.actions.enabled` | on | GitHub test results |
| `pushpug.actions.intervalSeconds` | `20` | seconds between looks at running tests (10–120; under 20 counts as 20) |
| `pushpug.actions.notifyOnPass` | on | also tell me when tests pass |
| `pushpug.actions.notifyFor` | `all` | `all`, `mine`, `team` |
| `pushpug.avatars` | on | commit authors' GitHub profile pictures |
| `pushpug.pullRequests.enabled` | on | Start New Task / Send for Review, pull request alerts |
| `pushpug.pullRequests.workflow` | ask | how your commits on main reach the team: `ask` (both buttons), `direct` (push straight to main, no reminders) or `pullRequest` (always via pull request). Each person picks their own |
| `pushpug.pullRequests.notifyTeam` | on | tell me when a teammate opens a pull request |
| `pushpug.gitlab.hosts` | `[]` | GitLab servers whose name doesn't contain "gitlab", e.g. `git.example.com` |
| `pushpug.updates.check` | on | once a day, look on GitHub for a newer PushPug (only for copies installed from a `.vsix`) |
| `pushpug.language` / `pushpug.theme` | auto · system | Thai or English; light, dark or match VS Code |

## Privacy

- **No telemetry.** Nothing about you or your code is collected.
- Your normal `git fetch` / `pull` / `push` go to your own remote.
- For **github.com** projects only, and only if enabled: test results and pull requests go through GitHub's API with **VS Code's built-in GitHub sign-in**. PushPug never asks you to paste a token and never
  saves one. While tests are running it asks every 20–30 s (slower to save battery) and stops when they pass. A failed result is
  looked at again every 5 minutes, in case someone runs it again. It slows down by itself near GitHub's rate limit.
- For **GitLab** projects, only after **PushPug: Sign In to GitLab**: pipeline results and merge requests go through that
  GitLab server's API with a personal access token you make (scope `api`). It's kept in VS Code's secret storage (your
  system's keychain) and sent only to that server. **PushPug: Sign Out of GitLab** removes it.
- **Profile pictures** load from GitHub, with or without a sign-in, also in other projects when an author uses a GitHub
  noreply e-mail. Turn them off with `pushpug.avatars`.
- **Update check:** once a day PushPug asks GitHub for the latest PushPug release (no sign-in, nothing about
  you or your code is sent). Copies from the Marketplace skip it. Turn it off with `pushpug.updates.check`.
- The optional background task only runs `git fetch` (and `gh api` or `glab api` for test results if you use the
  GitHub or GitLab CLI). It never pulls or changes your files.

## Troubleshooting

<details>
<summary><b>I don't get desktop notifications</b></summary>
<br>

Send a test from the wizard (**PushPug: Run Setup Again** → *Test*). Then check your system's notification
settings ([D. macOS](#d-macos-setup), [E. Windows](#e-windows-setup) or [F. Linux](#f-linux-setup)), and PushPug's own **do-not-disturb hours** and **Mute 1 hour**.

</details>

<details>
<summary><b>“Couldn't sign in to the remote”</b></summary>
<br>

PushPug uses the same git as your terminal. Press **Sync** once in Source Control to sign in, then PushPug can
check again. It never asks for passwords itself.

</details>

<details>
<summary><b>“Couldn't open … in the editor”</b></summary>
<br>

VS Code refused to open that file. The reason is in **View → Output → PushPug**. You can still settle it from a
terminal: edit the file, then `git add <file>`.

</details>

<details>
<summary><b>Pull stops because of a file with the same name</b></summary>
<br>

A teammate added a file that you already have on your computer but that Git doesn't track, for example your own
`config.json`, or you replaced a file with a folder of the same name and haven't committed that. Pulling would replace
yours, so PushPug stops and names it. Commit, rename or move yours, then pull again.

</details>

<details>
<summary><b>Start New Task picked a name ending in -2</b></summary>
<br>

A branch with the plain name already exists, on your computer or pushed by a teammate. The number keeps your work
out of theirs.

</details>

<details>
<summary><b>No test results show up</b></summary>
<br>

They appear for github.com projects that have checks (e.g. GitHub Actions), after you've signed in under
**PushPug Settings → GitHub & GitLab**. If you chose *No thanks* earlier, turn **GitHub checks** back on there.

</details>

<details>
<summary><b>Pug doesn't move after an update</b></summary>
<br>

Run **Developer: Reload Window** once — open panels keep the old version until they're reloaded.

</details>

---

## Development

```bash
npm install
npm run typecheck
npm test            # real git repos, a mocked GitHub API, and My Team in headless Chrome (skipped without Chrome)
npm run build
npm run smoke       # runs the extension in your local VS Code with an isolated profile (macOS)
npm run screenshots # renders every screen into docs/screenshots/
node scripts/guide-illustrations.mjs # draws the installation guide pictures into docs/guide/
npm run package     # builds pushpug-<version>.vsix
node scripts/mascot-render.mjs stills # Pug's faces for this README (docs/mascot/still/)
```

| Folder | What's in it |
|---|---|
| `src/git/` | everything that runs git: pull, conflicts, branches, undo, push. No `vscode`, tested on real repos |
| `src/core/` | logic without git or VS Code: schedule, GitHub checks, pull requests, shared files |
| `src/ext/` | the extension: commands, alerts, status bar, My Team, settings |
| `src/background/` | the job that checks while VS Code is closed |
| `src/notify/` | desktop notifications per system |
| `media/` | the pages (My Team, wizard, settings) and Pug |
| `src/i18n/locales/` | every text on screen, in English and Thai (command and setting names: `package.nls*.json`) |

Design decisions: [DECISIONS.md](DECISIONS.md) · Publishing: [PUBLISHING.md](PUBLISHING.md) ·
Releasing: raise `version` in `package.json`, rename `## Unreleased` in the changelog to it, push to `main`, then
`npm run release` (tags that version and pushes the tag; CI tests, packages and publishes).

## License

[MIT](LICENSE) · Pug, the mascot, is an original drawing made for PushPug.
