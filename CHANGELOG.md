# Changelog

## Unreleased

- **New picture while pulling:** the two ropes in Pug's mouth (red is yours, blue is the team's) hang down and braid into
  one, in place of the lines and dots. It looks the same in a narrow and a wide side bar
- **Fixed:** when Pug's state changed in the middle of a reaction, bits of it could stay: bark lines on the cheeks,
  stars, hearts, or the face from before you clicked Pug

## 1.2.0 — 2026-12-21

- **GitLab's own words:** on GitLab, alerts and My Team say *merge request !12* (GitHub: *pull request #12*), and
  the Open button shows the GitLab logo
- **GitLab account in PushPug Settings:** the GitHub page is now **GitHub & GitLab**, with a card that signs in to
  GitLab, shows which servers you're signed in to, and signs out
- **GitLab while VS Code is closed:** background alerts include pipeline results when the GitLab CLI (`glab`) is
  installed and signed in, as they already did with `gh` on GitHub
- **Save & send:** one button in My Team (or **PushPug: Save My Work and Send**) commits everything you changed with a
  message Pug writes for it, then pushes. New files that look like passwords or keys are left out unless you say so
- **GitLab:** pipeline results (with **Why did it fail?**) and merge requests work on gitlab.com and on your company's
  GitLab server, like on GitHub. Sign in once with **PushPug: Sign In to GitLab** (a personal access token, kept in the
  system keychain). Servers without "gitlab" in their name go in `pushpug.gitlab.hosts`
- **Cancel a pull that stopped at a conflict:** **Cancel the pull** in My Team (and in the conflict pop-up, or
  **PushPug: Undo Last Merge**) puts everything back as it was before the pull, uncommitted work included. It asks first
  when you already edited a conflicted file, and cancels nothing when you changed other files since. Also for
  **Get the Latest Main into My Branch**

## 1.1.1 — 2026-12-21

- **Pug has a softer look:** a real pug's head shape instead of a circle, tapered forehead folds and brows instead of a
  diamond and dots, a mask that blends into the fur, floppier ears and gentle shading. In the merge pose Pug now tugs a
  twisted cotton rope (red on your side, blue on the team's). Every expression and animation stays the same
- **Conflicts in binary files can be settled:** images, `.DS_Store` and other files that aren't text get **Use mine** and
  **Use teammate's** in My Team instead of buttons that did nothing. The same goes for a file one side changed and the
  other deleted. PushPug works out which side is yours for a merge, for uncommitted work and for a rebase
- A conflicted `.DS_Store` can be untracked and added to `.gitignore` (asks first, keeps the file, commits nothing)
- Fix: a file that couldn't be opened failed silently; now there's a message, and the reason is in Output → PushPug
- The help card says what the editor's choices mean and no longer looks like buttons; a rebase gets its own instructions
- Fix: Start New Task suggested a branch name a teammate had already pushed, and the work then couldn't be sent
- Fix: when the first Send for Review was turned away because the branch already existed on GitHub, **Merge, then push
  for me** had nothing to pull from
- Fix: the card of a pull request that conflicts with main now has **Send new commits** once there's something to send
- Fix: My Team could take until the next check to notice staged files, when VS Code's Git loaded after PushPug
- Fix: the "merged" screen stayed until the next check instead of a few seconds
- Fix: pulling failed with `merge.ff = only` in the git config when both sides had commits
- Fix: pressing Pull during a check showed nothing until the check was done, and a second press pulled again
- Fix: the same-file warning inside VS Code left out which commit it was about
- Fix: closing the GitHub sign-in question turned test results off as if you had pressed No thanks

Your work is safer:

- Fix: a pull with uncommitted work turned a staged deletion or rename into an unstaged one; it stays staged now
- Fix: on a Mac or Windows PC, a pull that would bring names differing only in case (`Readme` and `README`, `É` and
  `é`) failed with a Git error or left Undo unavailable. PushPug now stops first, changes nothing, and names the files
- Fix: **Undo** brought back a file you had deleted when a folder (or only Finder's `.DS_Store`) was in its place, or
  when it was a staged new file whose folder you deleted
- Fix: **Undo** couldn't put your uncommitted work back (it stayed in a safety copy) when a file of yours sat where a
  staged file's folder had been
- Fix: **Push** on a branch made with `git checkout -b my-task origin/main` put the commits straight on main. PushPug now
  asks first: send for review, or push to main. Switching branches while the question is open doesn't push the other one
- Fix: pulling replaced a local file Git ignores (e.g. your own `config.json`) when a teammate started tracking one with
  the same name, also inside a folder the team renamed. The pull now stops and names the file.
  **Start New Task** and **Back to main** stop as well. A `.DS_Store` no longer blocks
  any of them: the team's version, or none, takes its place
- Fix: pulling deleted untracked files in a folder that took the place of a tracked file (`utils` became `utils/index.js`),
  or the other way round. Commit them first; PushPug says which. The same goes for a folder in place of a file you had
  only staged: that pull failed and left a stash that Git would have applied at your next commit.
  On macOS and Windows it also goes for a staged `LIB` in place of the folder of a staged `lib/x`
- Fix: **Start New Task** and **Back to main** could lose a staged new file when its folder is a file on the other branch,
  when it took the place of a folder there, or when the names differ only in upper and lower case. They now stop and name
  the file
- Fix: **Undo** could lose edits when Git couldn't read all of them, could overwrite an ignored file made since, and
  worked on the wrong branch after switching. It now refuses and says why, also when you edited a file marked with
  `git update-index --assume-unchanged`. Your own copy of a file the team added with the same content stays
- Fix: the backup of uncommitted work was dropped when only part of it was still in the project
- Fix: an old *autostash* could make PushPug mix up "mine" and "teammate's" after `git merge --squash`, and then lose that
  stash. The same mix-up is fixed for `git pull --rebase=merges`
- When both of you renamed and edited the same file, it's opened as text instead of offering a half-merged version
- Files you stopped tracking (`git rm --cached`, or **Stop tracking .DS_Store**) stay that way after the next pull, and stay
  on disk when a teammate deleted them. If such a file is neither committed nor in `.gitignore`, the pull explains what to
  do first, because Git can't set the work aside
- When Git can't put your uncommitted work back after a merge, PushPug says so and where to find it

Lighter on your computer:

- Each check starts fewer Git commands when there's nothing new
- The pug rests when it's scrolled out of sight, draws half as many frames while it only breathes and blinks (a click or a new pose still gets every frame), and no longer uses more and more memory
  while My Team stays open
- A hidden My Team isn't sent updates, and the background job's files aren't rewritten on every check

More fixes:

- In a narrow side bar with a wide font (as on Linux), **Why did it fail?** wraps instead of spilling out
- Pull request lookups stop when PushPug shuts down instead of running on in the background
- Esc in the "which repository?" list pulled the first one anyway
- A hook that refuses the merge commit showed "0 files in conflict" instead of the hook's own message, and hooks that take
  over 30 seconds were cut off
- A rebase waiting to be continued was shown as "not on a branch, switch to one"
- Failed GitHub checks weren't announced when GitHub took over 3 seconds, and the views lagged behind until the pop-up was
  closed. Checks that pass after a re-run turn green, only the newest
  commit of a branch can make it "fixed", and cancelled ones no longer count as passed
- A project opened through a symbolic link was listed twice and alerted twice
- Settings that can't be saved (e.g. a typo in `settings.json`) say so; clicking check modes quickly no longer mixes two
  of them; **Reset all** includes the update check; an emptied number box keeps its value
- **Undo Last Merge** undid the first of several open projects instead of the last one merged
- **Send for Review** stopped after merging a branch that already existed on GitHub; it now goes on to the pull request
- "Merged!" stayed over a new conflict, or after an undo, for a few seconds
- No more "new commits" alert next to the answer to your own pull, push, undo or **Back to main**
- "Merge finished" no longer claims you're up to date when a teammate pushed in the meantime
- **Finish merge** and **Push** pressed twice act once; after a pull that conflicts, "new commits" no longer flashes up
- The headline in My Team updates when only the branch, the error or the authors change
- Keyboard and screen reader: My Team and the setup wizard keep the focus when they redraw, and every switch and box in the
  settings has a name. A failure log keeps its place when new commits arrive. In a narrow side bar, **Why did it fail?** and the pulling picture are no longer cut off
- Tasks work after the remote renames master to main, with a tag named like the branch, with `--ff-only` in a branch's
  `mergeOptions`, in single-branch clones and with a sparse checkout
- A branch deleted on the remote (normal after its pull request is merged, with `fetch.prune`) gave raw Git errors on check,
  pull and push; it's now simply a branch without an upstream
- A task branch pushed from a single-branch or shallow clone stayed "not published"
- **Check for Updates** works while an earlier update pop-up is still open or an automatic look is running; **Send test** in the wizard answers right away

## 1.0.3 — 2026-11-05

- **Pug tells you about new versions:** copies installed from a `.vsix` look on GitHub once a day and offer
  **Install update** (downloads it, installs it, offers a reload). New command **PushPug: Check for Updates**,
  setting `pushpug.updates.check`. Marketplace copies are left to VS Code
- PushPug Settings → GitHub: choose how commits on main reach the team (ask / straight to main / always a pull request)
- Fix: uncommitted work could be lost — after an autostash conflict thrown away with `git reset --hard`, the stash
  holding that work was dropped. It's now kept unless the work is really still in the working copy
- Fix: a cherry-pick or revert conflict was mistaken for an autostash conflict when an old autostash was left over
- Fix: a clone of an empty repo never noticed the teammate's first push
- Fix: two GitHub checks with the same name in different workflows were merged, which could hide a failure
- Fix: Start New Task failed when a branch called `task` existed; a free name is now found
- Fix: Push (check first) failed when the local branch name differed from its upstream
- Fix: "403" anywhere in an error (e.g. a repo URL) was reported as a sign-in problem
- Fix: Undo merge vanished in repos with tens of thousands of untracked files, and after a second pull that was up to date
- Fix: pull request notices (merged, closed, conflicts, teammate opened one) were lost for good during quiet hours
- Fix: Windows toasts — a curly quote in a commit subject or name could break out of PowerShell and run code;
  data now goes in as base64
- Fix: `vscode://` links only act on repos PushPug already watches, and paths with `+` or `&` work
- Fix: Windows background task with a non-English (e.g. Thai) user name never ran
- Fix: the macOS background job's `launchd.log` grew forever; it's gone
- Fix: a background alert stayed on screen after you pulled while VS Code was closed
- Fix: an alert whose text started with "-" was dropped by alerter
- "Send for review" is hidden from the Source Control bar when you push straight to main
- My Team fits a narrow side bar (e.g. a MacBook with the side bar dragged to its minimum): smaller Pug and padding, commit
  badges move under the text, author and time no longer break one letter per line, buttons and file names don't get cut off
- Pick how your commits on main reach the team with `pushpug.pullRequests.workflow`: **ask** (new default: My Team offers both
  **Push to main** and **Send as pull request**), **direct** (push straight to main, no pull request reminders) or **pullRequest**
  (the old behaviour). It's a personal setting, so one teammate can push to main while another always uses pull requests

## 1.0.2 — 2026-10-23

- Pressing **Finish merge** on the "all conflicts fixed" pop-up could hang PushPug for that repository (it waited for itself); checks now run their follow-ups after releasing the repository
- A push refused by another GitHub rule (e.g. push protection finding a secret) is no longer mistaken for "this branch only accepts pull requests"; it gets its own explanation
- My Team cards no longer jump or fade in again on every check (they're only redrawn when something changed)
- Activity Bar icon is now a paw print (clearer at small sizes than the pug head)
- Pull requests: **Start New Task** makes a branch from the latest main (uncommitted work comes along);
  **Send for Review** pushes it and opens the pull request on GitHub (or sends new commits to the open one).
  Commits made on main by mistake are moved to a task branch, and main is put back in line with the remote.
  PushPug tells you when your pull request is merged (**Back to main**: switch, pull, delete the finished branch),
  closed, or conflicts with main (**Get the latest main**), and when a teammate opens one. A card in My Team shows
  the task and its pull request. A push refused by branch protection / rulesets is explained, with
  **Send for review instead**. Settings `pullRequests.enabled`, `pullRequests.notifyTeam`
- Renamed to PushPug (was PushPal); the mascot is now called Pug. The old background job is removed on first run;
  settings saved under `pushpal.*` need to be set again
- GitHub checks: after your pushes and your teammates', PushPug follows the commit's check runs and statuses
  and tells you how it went ("✅ All checks passed (4/4)" / "❌ Checks failed: 1 of 4 — Test (ubuntu-latest)").
  A teammate's failing push says "maybe don't pull it yet" (See what broke / Pull anyway / Later); you're told
  when it's fixed. Status bar ✓ / ✗ / ⏳; a badge on every commit in My Team that opens the list of checks,
  and for a failing GitHub Actions job the failed step, the last 30 log lines and a plain-language hint.
  Uses VS Code's GitHub sign-in (asked once); background alerts include checks when the `gh` CLI is signed in.
  New wizard step and settings (`actions.notifyOnPass`, `actions.notifyFor`)
- Push (check first): fetches before pushing and offers "Merge, then push for me"; rejected pushes from VS Code's
  own Push / Sync are explained with the same offer
- Undo the last merge for 10 minutes, uncommitted work included (refuses, with a reason, after new commits or edits)
- Git errors explained in plain language with the fix, plus "Show full message"
- Do-not-disturb hours and "Mute 1 hour" (status bar keeps updating; missed alerts come afterwards)
- README rewritten (English) with install steps for macOS and Windows and a how-to section
- My Team timeline shows commit authors' GitHub profile pictures (initials when there's none); setting `pushpug.avatars`
- New mascot: Pal is a flat-style pug head whose expressions follow what's going on — asleep when you're up
  to date, sniffing while checking, startled and barking when a teammate pushes, tugging a two-colour rope
  while merging, jump-spinning on success, puzzled at conflicts, teary when GitHub Actions fail, winking when
  they pass, wiggling when you poke it (heart eyes after a few pokes). Random idle life (blinks, ear twitches, glances, little smiles).
  Animated with GSAP; respects reduced motion
- New extension icon and Activity Bar icon (pug head)
- Check frequency modes: ⚡ Fastest (10 s), ⚖️ Balanced (30 s, new default), 🔋 Battery saver (60 s) and 🛠 Custom,
  in the setup wizard (new step) and the settings page, each with checks/hour and data/hour estimates from measured fetch sizes
- Automatic battery saving: idle, low battery (not plugged in), Low Power Mode / Battery Saver, plugged in = normal;
  the status bar tooltip explains when and why checks are slower
- Checking hours (e.g. 08:00–23:00), honoured by the background job too
- Separate background interval (60–3600 s); the background job re-reads its settings on every run
- GitHub Actions watcher: status bar progress while tests run, a message when they pass or fail
- New “PushPug Settings” page (Notifications / Frequency & battery / Language & theme / GitHub), live two-way sync with
  VS Code Settings, Restore defaults; new command “PushPug: Switch Check Mode”
- Values outside their range are pulled back in and you're told what changed
- `pushpug.checkIntervalSeconds` now allows 10–300 s (default 30). An explicit value from 1.0.0 is kept and the mode becomes Custom
- New mascot: Pal is now a round face whose brows, eyes, mouth and cheeks change with the state
- Poke Pal: it squishes, bounces and giggles, and gets dizzy if you poke too fast
- Activity bar icon matches the new face
- Releases: `npm run release` bumps the version and pushes a tag; CI publishes to the Marketplace and Open VSX
- Fix: background-worker test no longer expects launchctl/schtasks on Linux

## 1.0.0 — 2026-10-22

First release.

- Checks the remote every 60 s and whenever VS Code regains focus; one alert per new commit
- Same-file warning (uncommitted, committed-but-unpushed and new files)
- One-click “Pull in changes” (`git pull --no-rebase --autostash --no-edit`) that never loses uncommitted work
- Conflict guide: merge vs. autostash conflicts, Merge Editor, “Finish merge”, automatic autostash cleanup
- Status bar with four states; multi-repo workspaces; branches without upstream
- Desktop notifications on macOS (alerter / osascript), Windows (toast) and Linux (notify-send)
- Optional background checks while VS Code is closed (LaunchAgent / Task Scheduler), self-removing on uninstall
- Setup wizard, “My Team” view with timeline and mascot animations
- Thai and English; Light, Dark and Match-VS-Code themes
