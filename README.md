# Turink Toys

macOS housekeeping utilities that people and AI agents drive through the same core.

Most desktop utilities are built for a person clicking buttons, and an agent that
needs the same work done is left scraping human-readable output. This tool treats
both as first-class callers. A graphical window, a Finder context menu, a terminal
command and an agent all reach identical code, and the executable describes its
own capabilities so an agent can discover and call them without external
documentation.

The repository also holds a separate Android app under [`android/`](android/),
described in [Android app](#android-app), and a Windows client for that app's
DirectBridge under [`windows/`](windows/), described in
[Windows client](#windows-client). They share the name and the repository, not
code.

## Install

```bash
brew install --cask reinlainer/tap/turink-toys
```

That installs the application into `/Applications` and the `turink-toys`
command alongside it. `brew upgrade` updates both.

Without Homebrew, download the archive from the releases page, move the
application to `/Applications`, and clear the quarantine attribute, which a
build that is not notarised needs in order to launch:

```bash
xattr -dr com.apple.quarantine "/Applications/Turink Toys.app"
```

## Status

Working: the core, the command line interface, the Finder quick actions, the
desktop application and the Homebrew cask. The build is not signed with a
Developer ID, so updates go through Homebrew rather than replacing the
application in place.

## What it does

| Command | Purpose |
|:---|:---|
| `archive.compress` | Create a zip archive that extracts correctly on Windows |
| `archive.extract` | Extract an archive, recovering names written in a legacy code page |
| `archive.inspect` | Report the contents, encoding and flags of an archive |
| `archive.verify` | Check whether an existing archive will extract cleanly on Windows |
| `disk.targets` | List cleanup locations, their slugs and what removing each costs |
| `disk.report` | Measure how much space developer caches occupy |
| `disk.clean` | Move caches and unused toolchains to the Trash |
| `disk.restore` | Return items a previous cleanup moved to the Trash |
| `power.status` | Report the current sleep and lid settings |
| `power.lid` | Choose whether closing the lid puts the machine to sleep |
| `power.lid-access` | Allow switching lid sleep without the administrator password, or take that away |
| `power.keep-awake` | Suppress idle sleep for a set number of minutes |
| `apps.list` | List installed applications that can be removed |
| `apps.uninstall` | Move an application and the files it left in the Library to the Trash |
| `apps.cleanup` | Finish removals: move the data folders a removal could not move to the Trash |
| `apps.restore` | Return applications and data a previous removal or cleanup moved to the Trash |
| `images.list` | List the subfolders, photos, videos and PDFs in a folder |
| `images.count` | Count the photos, videos and PDFs inside folders, and pick a few to preview |
| `images.selected` | List the items picked in the viewer |
| `images.select` | Add photos, videos or PDFs to the selection, take them off it, or clear it |
| `images.copy` | Copy photos, videos or PDFs into another folder |
| `images.move` | Move photos, videos or PDFs into another folder |
| `images.trash` | Move photos, videos or PDFs to the Trash |
| `images.restore` | Return items that a previous images.trash moved to the Trash |
| `images.default-app` | Show which application opens each photo type by default |
| `images.set-default-app` | Make an application the default for photo types, or give them back to Preview |
| `clipboard.list` | List the images kept from the clipboard, the last day apart from the rest |
| `clipboard.save` | Keep the image on the clipboard now |
| `clipboard.copy` | Put kept images back on the clipboard |
| `clipboard.collect` | Turn keeping clipboard images on or off |
| `claude.list` | List the Claude desktop apps kept side by side, which run and which need a sign-in |
| `claude.create` | Add another Claude with a name and a data folder of its own |
| `claude.open` | Start a Claude, or bring its window to the front when it already runs |
| `claude.rename` | Change the name a Claude is shown under |
| `claude.reorder` | Move an added Claude to another place in the list |
| `claude.quit` | Quit one running Claude and leave the others alone |
| `claude.remove` | Move a Claude's data folder to the Trash and take it off the list |
| `mouse.status` | Report whether wheel reversal and wheel button capture are on |
| `mouse.reverse` | Reverse the scroll direction of mouse wheels and leave the trackpad as it is |
| `mouse.capture` | Hold the wheel button to copy a screenshot of a selected area to the clipboard |
| `mail.status` | Report whether a mail account is stored, whether it can send, and how far each mailbox has been read |
| `mail.fetch` | Read the next messages of a mailbox without changing anything on the server |
| `mail.commit` | Record that the messages a `mail.fetch` returned have been handled |
| `mail.send` | Send a plain text message from the stored mail account |
| `mail.attachment` | Save one attachment of one message to a file, without changing anything on the server |

### The archive problem

macOS writes zip archives without the UTF-8 filename flag. Windows Explorer then
decodes those names with the system code page and shows unreadable text. macOS
also stores names in decomposed form while Windows expects composed form, and it
permits characters such as `:` that Windows rejects outright.

`archive.compress` sets the flag, normalises names and substitutes characters
Windows cannot create, reporting every substitution rather than renaming
silently. `archive.extract` handles the reverse case, recovering names from an
archive that arrived without the flag.

## Usage

```
turink-toys <domain>.<verb> [targets...] [options]
```

```bash
turink-toys archive.compress ~/Documents/report
turink-toys archive.verify ~/Desktop/bundle.zip
turink-toys disk.report
turink-toys power.status
```

Three output modes are available. The default prints formatted text, `--json`
prints a single result object, and `--stream` prints every event as NDJSON.

## For agents

The executable is the documentation. Nothing needs to be installed or configured
beyond the binary itself.

```bash
turink-toys capabilities --brief    # task list with purpose, risk and cost
turink-toys help <task>             # arguments, examples and error codes
turink-toys capabilities --json     # full manifests and input schemas
```

Start with `capabilities --brief`, which is small enough to read in full, then
call `help <task>` for the one task you need. Reading every schema up front
wastes context.

Every failure carries a stable code and a hint naming the next command:

```json
{
  "status": "error",
  "error": {
    "code": "ENCODING_AMBIGUOUS",
    "message": "3 name(s) lack the UTF-8 flag, so the code page has to be chosen.",
    "hint": "Re-run with --encoding euc-kr, or with --auto to accept the top candidate.",
    "retryable": true
  }
}
```

Tasks never wait for input. Where a choice is required, the task returns the
candidates and stops so the caller can decide and call again.

### Confirming destructive work

Anything that cannot be undone computes a plan first and refuses to act until
that plan's hash comes back:

```bash
$ turink-toys disk.clean --targets xcode.deriveddata --json
{"status":"needs_confirm","plan":{"hash":"sha256:9f3c…","summary":"3 path(s), 18.4 GB"}}

$ turink-toys disk.clean --targets xcode.deriveddata --confirm sha256:9f3c… --json
{"status":"ok","result":{"freedReadable":"18.4 GB"}}
```

If the filesystem changes in between, the recomputed hash differs and the run
stops rather than acting on a stale picture.

`turink-toys agent-snippet` prints a paragraph to paste into an agent instruction
file. It writes nothing itself.

## Exit codes

| Code | Meaning |
|:---|:---|
| 0 | Success |
| 1 | Failure during execution |
| 2 | Usage or argument error |
| 3 | Confirmation or acknowledgement required |
| 4 | Administrator rights required |
| 5 | Plan no longer matches the filesystem |
| 6 | Partial completion |
| 7 | Another run holds the domain lock |

## Safety

Tasks declare a risk level that determines what happens before they run.

| Level | Behaviour |
|:---|:---|
| `read` | Runs without confirmation |
| `create` | Never overwrites an existing file; picks a free name instead |
| `mutate` | Requires administrator rights and verifies the change afterwards |
| `destroy` | Requires a confirmed plan hash and moves to the Trash rather than deleting |

Path validation lives in one place in the core, so no front end can reach a task
without passing it. Deletion is confined to the home directory, with one
exception: an application bundle inside `/Applications` or `~/Applications`.

`apps.uninstall` removes an application together with the files under
`~/Library` named after its bundle identifier or after a helper or extension
shipped inside it, and the Group Containers its signature declares. A folder
that only shares the application's name is included but marked as such in the
plan. A Group Container or component that another installed application from
the same vendor also uses is left in place and listed as kept. Applications
protected by System Integrity Protection, this tool itself, anything running
and anything with a cloud storage account still connected are refused; the
account is disconnected in the application first, so its synced folder is not
left behind. Finder asks for an administrator password itself when the bundle
belongs to another user.

macOS lets only a process with Full Disk Access move another app's data in
`~/Library/Containers` and `~/Library/Group Containers`: Turink Toys in the
window, the terminal app on the command line. When a plan holds such folders
and that access is missing, the plan says `needsFullDiskAccess` and the window
offers to open the setting before anything moves. Data folders that still stay
behind once their application is gone are kept on a pending list, which
`apps.list` reports as `leftovers` and the window shows above the list;
`apps.cleanup` finishes them. A folder moved by hand, or one whose application
is installed again, drops off the list. Releases after 0.3.0 are signed with one
certificate, so macOS keeps Full Disk Access across updates; moving to the first
of them from 0.3.0 or earlier needs it granted once more.

Items under the home directory move into the Trash with `/usr/bin/trash` and
back out by their exact path. Applications move through Finder, which raises
the administrator prompt for a bundle another user owns; macOS asks once to
allow this tool to control Finder. Each route falls back to the other when it is
refused: Finder's scripted moves are denied for some items, such as another
app's sandbox container under `~/Library/Containers`. The Trash renames an item
whose name is taken, so a run records the name the item actually received, and
a restore puts it back under its original name without replacing anything that
has appeared there since.

Cleanup locations are classified by what they hold rather than by whether
removing them is permitted. A `cache` is rebuilt automatically by the tool that
owns it. A `toolchain` has to be downloaded and installed again, so `disk.clean`
states the consequence and asks for `--include-toolchains` before touching one.
Both can be removed: whether an Android SDK or a set of simulator devices earns
its disk space depends on how often that toolchain is used, which only its owner
knows.

The built-in list suits a machine in active development. To reclassify an entry
or add a location of your own, write
`~/Library/Application Support/turink-toys/targets.json`:

```json
{
  "overrides": { "xcode.simulators": { "kind": "cache" } },
  "targets": [
    { "slug": "my.renders", "name": "Render output", "path": "~/Work/renders", "kind": "cache" }
  ]
}
```

Custom entries pass through the same checks as built-in ones.

Raising privilege is confined to the `power` and `tunnel` domains. Because an
agent cannot answer an authentication prompt, `power.lid` returns exit code 4
with an explanation rather than failing opaquely.

`power.lid-access` removes that prompt for the lid setting, once:

```sh
sudo turink-toys power.lid-access --action grant
turink-toys power.lid --sleep off --minutes 180   # no sudo from now on
```

Granting installs a rule in `/etc/sudoers.d/` that lets your account run exactly
`/usr/bin/pmset -a disablesleep 0` and `/usr/bin/pmset -a disablesleep 1` as
root without a password, and nothing else. No file you own, such as the app or
this command line, is ever allowed to run as root. The rule is root-owned, mode
0440, and checked with `visudo -cf` before it takes effect.

The automatic restore no longer needs root each time. Granting also installs a
root-owned daemon that wakes every minute and at boot, reads the restore time
`power.lid` writes, and switches sleep back on once that time has passed, whether
or not the app is running. Any program running as you can also switch this one
setting, or move the restore time; nothing else is opened up.
`--action revoke` removes the rule and the daemon, keeping a pending restore.
Without the access, or if it is incomplete, `power.lid` needs root as before.

Every run writes an NDJSON journal under
`~/Library/Application Support/turink-toys/runs/`, which is how the graphical
application and the command line observe each other's work. Entries older than
thirty days are swept once a day, on the first run after the interval passes.
A task that returns personal content, such as `mail.fetch`, is never journalled.

## Mail

Reading uses one IMAP account and never changes it. The mailbox is
opened with `EXAMINE`, which the server treats as read-only, and messages are
fetched with `BODY.PEEK`, so read marks stay as they were. There is no way to
move, flag or delete mail.

A person enters the account once, on the MCP screen of the window: IMAP server,
port, account and password, and for sending an SMTP server, port and sending
address (left empty, sending stays off). The window logs in with them first and stores them
only if the server accepts them, or, when the server cannot be reached at that
moment, on request without the check. They go into the login keychain as one
item; the password reaches the keychain tool on its standard input, so it never
appears in a process's arguments, and no task, journal or agent receives it.
Passwords are limited to printable ASCII, which is what the keychain tool reads
back unchanged.

The connection is plain IMAP without TLS or STARTTLS, because the server this
was built for offers neither; SMTP uses STARTTLS only when the server offers
it. The account and password therefore cross the network unencrypted; use it
only on a network you trust.

Reading continues from a recorded point. The first read names a start date;
each `mail.fetch` returns at most `--limit` messages, oldest first, with the
sender, recipients, subject, plain text body (HTML is turned into text) and the
index, name, type and size of each attachment. Nothing is recorded until `mail.commit`
is called with the `next` fields of the reply, so a caller that fails half way
receives the same messages again rather than skipping them.

```bash
turink-toys mail.fetch --since 2026-11-01 --json
turink-toys mail.commit --uid-validity <uidValidity> --uid <uid> --date <date> --json
turink-toys mail.fetch --json     # continues after the committed point
```

Attachments are listed, not downloaded, by `mail.fetch`. `mail.attachment`
saves one of them: the message is named by its `uid` and the attachment by its
`name` or its `index` in that list. It reads the message with `BODY.PEEK[]`
from a mailbox opened with `EXAMINE`, so nothing on the server changes. The
file goes to `turink-toys-mail` in the temporary folder, or to the folder
given with `--output` (under the home directory). An existing file is never
overwritten; the name gets `-2`, `-3` and so on instead. Path separators,
colons, control characters and leading dots are taken out of the name. An
attachment larger than `--max-mb` (25 by default, at most 50) is refused, and
a message larger than three times that is refused before it is downloaded.

```bash
turink-toys mail.attachment --uid <uid> --name report.pdf --json
turink-toys mail.attachment --uid <uid> --index 2 --output ~/Downloads --json
```

Sending takes the same account and password. `mail.send` sends plain text to
`--to` and `--cc` addresses, optionally as a reply (`--in-reply-to` with the
`messageId` from `mail.fetch`). The first call returns the whole message as a
plan with a hash and sends nothing; the message goes out only when the same
call is repeated with `--confirm` and that hash, so what a person approved is
exactly what is sent. A copy is then added to the mailbox the server marks as
Sent. Attachments are not supported, and the message body is never journalled.

```bash
turink-toys mail.send --to someone@example.com --subject "Hello" --text "Hi" --json
turink-toys mail.send --to someone@example.com --subject "Hello" --text "Hi" --confirm sha256:… --json
```

### As an MCP server

`turink-toys mcp` serves, over standard input and output, every task whose
manifest sets `mcp: true`; today those are `mail.status`, `mail.fetch`,
`mail.commit`, `mail.send` and `mail.attachment`. A tool that needs confirmation, such as
`mail_send`, answers its first call with the plan and takes the hash back in a
`confirm` argument once the person approved it. Account setup is not a task and is not offered there. The agent
client starts the server when it needs it, so nothing keeps running and no
port is opened.

The MCP screen of the window lists Claude Desktop, Claude Code, Codex and
Antigravity with buttons that register Turink Toys with each one or remove it
again. The same is available as tasks: `mcp.clients` reports where it is
registered, `mcp.unregister` removes it, and `mcp.register` adds it, writing the `mcpServers` entry of Claude Desktop's
settings file (which takes effect after Claude Desktop restarts) and using the
`mcp add` command of the others. An entry pointing at another copy of the
application is replaced. Only the installed application can register, since
the launcher an agent starts lives inside it.

```bash
turink-toys mcp.clients
turink-toys mcp.register claude-desktop
turink-toys mcp.unregister codex
```

Any other client that takes a command can be given `turink-toys mcp`.

## Desktop application

```bash
npm install
npm run app
```

The window has one screen per area rather than one per task:

| Screen | Tasks it brings together |
|:---|:---|
| Archive | Drop files to compress them; drop zip files to extract or check them. Checking runs `archive.inspect` and `archive.verify` together |
| Disk Cleanup | `disk.targets` and `disk.report` as one sized list, `disk.clean` on the selection, and `disk.restore` from the list of recent cleanups |
| Applications | `apps.list` with icons and search, `apps.uninstall` on the selection, `apps.cleanup` for unfinished removals, and `apps.restore` from the list of recent removals |
| Power | `power.status` as a summary, with `power.keep-awake` and `power.lid` as two settings. Each is set for up to 24 hours, on a slider in half-hour steps or by typing the time it should end. The lid setting runs under the macOS administrator prompt until switching without the password is allowed, which the card offers the first time and can undo |
| Images | `images.list` as subfolders and thumbnails beside a large preview, sorted by name, date or kind; `images.count` fills each folder tile with photos from inside it and a count that includes its subfolders; `images.select` and `images.selected` for the items gathered across folders, shown in a strip under the path, with two to four photos compared side by side; `images.copy` and `images.move` to send them on, `images.trash` and `images.restore` behind ⌘⌫ and Undo; `images.default-app` and `images.set-default-app` behind View Options |
| Claude | `claude.list` as one row each with its state, `claude.create`, `claude.open`, `claude.rename`, `claude.quit` and `claude.remove`. Rows can be dragged into order with `claude.reorder`, below the default one. The email a Claude signs in with is entered here and is not part of any task |
| More | Small tools as cards, currently `mouse.reverse` and `mouse.capture` as two switches on one card, with `mouse.status` behind both. A tool moves to a screen of its own once it grows |

The tasks themselves stay separate, because that is the contract the command
line and agents call. A task no screen covers yet also appears under More, below
the cards, with a form generated from its manifest, so a new task is reachable
from the window before anyone designs a screen for it. Each action has a button that copies the same
work as a terminal command, to paste into a script or hand to an agent.

A menu bar item opens the Clipboard and Power screens, saved folders, the proxy
tunnel once it is installed, and the window where it was left. The items named
after a screen follow the window's language.

Settings, at the bottom of the sidebar and behind ⌘, or Settings… in the menu
bar menu, holds Open at Login, the language, and the arrangement of both menus.
The sidebar lists every screen in an order changed by dragging a row or with ⌥↑
and ⌥↓; once the order is changed, a screen added in a later version appears at
the end. The menu bar menu is put together separately, because it is for the
few things opened most: screens, the folders submenu and the proxy tunnel
submenu can be added, removed and reordered, and a new screen is never added on
its own. Opening the window, Settings and Quit always close the menu. Each list
can return to its default, and both are saved in the settings file, where a
name this version does not know is ignored.

Double-clicking a photo opens the viewer, a window of its own that is reused for
every photo. It shows the photo alone; the file name, zoom and buttons appear at
the top edge and the folder's thumbnails at the bottom edge when the pointer
goes there. Arrow keys, a mouse wheel notch or a sideways trackpad swipe turn
one page; a pinch, ⌘ + wheel or a double-click zooms around the pointer; P
selects the photo and ⌘⌫ moves it to the Trash. N, the button at the top or View
Options keeps the file name over the photo, and a long name is cut in the middle
so the end that tells an edited copy apart stays. Full screen covers the current
screen in place rather than moving to a desktop of its own. JPEG, PNG, GIF,
WebP, AVIF and BMP are drawn directly; HEIC, TIFF and camera RAW files are
converted with the macOS `sips` tool and thumbnails come from Quick Look. A large
photo is shown from a copy about the size of the window, drawn by a small native
helper, and from its own pixels once it is zoomed in beyond that copy. All of
these are cached under `~/Library/Caches/Turink Toys/images`.

C compares photos in the same window, from the Images screen or from the viewer.
Two to four selected photos are compared, together with the one on screen in the
viewer; otherwise the current photo is compared with the next one. They are
placed side by side, one above the other or two by two, whichever shows them
largest, and photos of different resolutions are matched in size. Zooming and
moving apply to all of them. Holding ⌥ moves or zooms one photo on its own,
which lines a cropped copy up with its original; the alignment then holds
through zooming, moving and resizing the window, and an ⌥ double-click undoes
it. C goes back to one photo and Esc to where the comparison began.

The size remembered for the viewer window is the last one set by hand; sizes the
app chooses to fit a photo or a comparison are not remembered.

Videos and PDFs sit among the photos. A video plays in the preview and in the
viewer, served in ranges so seeking does not wait for the whole file; H.264 and
HEVC play, and a codec Chromium does not carry, such as ProRes, offers the
default app instead. A PDF scrolls through its pages in Chromium's own viewer.
Video length and page count come from Spotlight, and the player supplies a
video's length where Spotlight does not index the folder.

The bundle declares itself a viewer for images, videos and PDFs, so it appears
under Open With in Finder. It never becomes the default app on its own.
`images.set-default-app` makes it the default for nine photo types through the
small helper `Turink-Toys Default App`; since macOS 26.4 the system asks once
per type before it changes, and a type where the person keeps the current app
stays as it was. Changing it in Finder's Get Info window asks nothing.

The Activity panel, closed by default, shows runs as they happen, including
ones this window did not start. A task invoked from the terminal or from a
Finder quick action writes to the same journal, and the app tails that
directory, so an agent working in the background stays visible.

## Language

English and Korean are available. The window follows the system language on
first launch and remembers a choice made in Settings. The command line accepts `--lang ko`, and `TURINK_TOYS_LANG` overrides
both without touching the machine's own settings.

Only text a person reads is translated. Error codes, JSON field names and the
hints an agent parses stay in English in every locale, because a caller that
branches on a code must not depend on which language the machine happens to be
set to.

```bash
turink-toys disk.clean --targets android.sdk --lang ko
# NEEDS_ACKNOWLEDGEMENT: 선택한 대상 가운데 재설치가 필요한 항목이 있습니다.

turink-toys disk.clean --targets android.sdk --lang ko --json
# {"error":{"code":"NEEDS_ACKNOWLEDGEMENT","message":"1 target(s) have to be …
```

Adding a language means one file under `packages/core/src/i18n/`. English lives
in the task manifests themselves, so an untranslated string falls back to real
text rather than to a key.

## Several Claudes at once

The Claude desktop app holds one account at a time. Each entry on the Claude
screen is the same app started with a data folder of its own, so several
accounts stay signed in and open together. The first entry is the Claude opened
from the Dock; the others keep their folders under
`~/Library/Application Support/turink-toys/claude/`. A Claude that already runs is
brought to the front instead of being started again, because two processes on
one folder would write over each other.

Each row says how its Claude is, and choosing it starts that Claude or brings it
to the front. Start All appears when more than one is off.

A Claude can be given the email it signs in with. While it runs with nobody
signed in, ask for a sign-in in its window as usual: when the mail arrives, its
link goes to that Claude and it is signed in. The mailbox is read over IMAP
without marking anything as read, every ten seconds for ten minutes after that
Claude was last in front, and not at all otherwise. A link is sent once, only to
a Claude that still has nobody signed in, and only from a mail that arrived
after it began waiting. macOS asks once whether Turink Toys may control Claude,
which is how one process among several is addressed.

Claude can also ask for a new sign-in while it runs signed in, for example in a
Remote Control session. Check Sign-in Mail in its row then looks for a mail of
the last ten minutes, read or not, every ten seconds until one arrives or ten
minutes pass. Sign In hands its link to that Claude, which keeps running, and
Open in Browser opens it there instead. A mail with a six-digit code shows the
code. Nothing is sent before one of them is chosen.

Addresses and passwords are kept in one login keychain item, apart from the
account the mail tasks use, and are deleted once no Claude uses them. No task,
journal or agent receives an address, a password, a link or a code.

## Mouse

macOS applies natural scrolling to the trackpad and to every mouse at once.
`mouse.reverse` flips only scroll events that arrive in notches, which is how a
wheel reports, and passes continuous ones from the trackpad and Magic Mouse
through untouched. Every wheel mouse is reversed alike; one already reversed by
its own software, such as Logi Options+, is reversed twice, so turn one of the
two off.

`mouse.capture` starts the macOS area screenshot when the wheel button is held
still for 0.4 seconds, and the picture goes to the clipboard. A shorter press is
passed on as the wheel click it is. So is a drag with the button held, and a
press with a modifier key. It presses the shortcut set for "Copy picture of
selected area to the clipboard" rather than taking the picture itself, so it
needs no Screen Recording permission. If that shortcut is turned off in System
Settings, `mouse.status` says so.

Both are done by Turink-Toys Mouse, a small background application in
`~/Library/Application Support/turink-toys/helpers.noindex/` that runs as the
launch agent `toys.turink.app.mouse`. It needs one
permission for both, under System Settings > Privacy & Security > System & App
Protection Override (Accessibility in earlier versions of macOS).

macOS 27.3 and later do not put the helper in that list by themselves. Press +,
add Turink-Toys Mouse, and choose Override System Protections; the window has a
button that shows the helper in Finder, from where it can be dragged into the
file panel. Choosing individual applications instead leaves the wheel unchanged.

The permission belongs to that helper, so it is installed outside the
application bundle and replaced only when the helper itself changes. A
replacement signed with the same certificate keeps the permission. One built
without a certificate does not, and macOS asks again.

Up to 0.3.0 the wheel was reversed by a helper named Turink-Toys Scroll
Reverser. It keeps working after an upgrade. The next time either tool is turned
on or off, Turink-Toys Mouse takes over and the former helper is removed, which
is when macOS asks for the permission again.

Turning both off removes the launch agent. A plain `brew uninstall` leaves it
running, so turn them off first or uninstall with `--zap`.

## Releasing

```bash
npm run bundle     # assemble Turink Toys.app
npm run release    # package dist/turink-toys-<version>.zip and its checksum
```

Pushing a `v*` tag runs the same steps on a macOS runner, publishes the archive
and rewrites the cask in the tap from `packaging/turink-toys.rb`. The cask is
generated rather than edited, so its version and checksum cannot drift from the
release they describe.

The workflow signs with the certificate in the `MAC_SIGNING_P12` secret, the
`.p12` file in base64, and its password in `MAC_SIGNING_PASSWORD`. In this
repository a release stops when they are missing, since one signed otherwise
would lose the permissions people have granted.

Updating the tap needs a `TAP_TOKEN` secret with write access to the tap
repository. Without it the release still publishes and only the cask step is
skipped.

The archive is produced with `ditto` rather than `zip`, because a bundle's
symlinks have to survive the round trip or the application will not launch.

## Building a bundle

Running from source shows Electron's own name in the menu bar and the Dock,
because macOS reads those from the running bundle rather than from anything the
process sets. Building one carries the product name instead:

```bash
npm run install:release # build Turink Toys and replace the copy in /Applications
npm run install:dev     # the same for Turink Toys-dev, for trying a change
npm run uninstall:dev   # remove Turink Toys-dev and open the release again
npm run bundle          # only build it, into build.noindex/
npm run clean           # remove build output and withdraw it from Launch Services
```

`install:release` is the one for everyday use. A change is tried with
`install:dev` while the release stays installed. Both use the same settings and
data, so installing one quits the other, and installing the release removes the
development build. It is kept only while agent sessions still use it, and
`uninstall:dev` removes it afterwards.

macOS ties a granted permission to the certificate a build is signed with. To
keep permissions from one build to the next, name a properties file in
`local.properties` at the root, which git ignores, or in the
`TURINK_TOYS_MAC_SIGNING_PROPERTIES` variable:

```properties
turinkToys.macSigningProperties=/path/to/signing.properties
```

That file holds `p12File`, a path relative to itself, and `p12Password`. A
self-made code signing certificate is enough. Without one the build is signed ad
hoc and works the same, but every build is asked for its permissions again.

Either install leaves one copy of its
build on the machine: the previous one is deleted rather than moved to the
Trash, the built bundle is removed once copied, and Launch Services forgets
both, since macOS offers every copy it has seen in Spotlight, Launchpad and
Open With. Agents that are connected keep their connection.

A development build is named `Turink Toys-dev` and identified as
`toys.turink.app.dev`, so it never looks like a second copy of an installed
release. Two bundles sharing an identifier appear together in Launchpad and
either may answer when the application is opened.

Deleting the directory is not enough on its own, because macOS remembers a
bundle it has seen. `npm run clean` unregisters it as well, and `npm run bundle`
runs it first so entries cannot accumulate.

`npm run bundle:release` produces the shipping identity without installing it.
The release workflow uses it; there is rarely a reason to run it by hand.

## Finder quick actions

```bash
node integrations/quick-actions/install.js
```

Installs quick actions for `archive.compress`, `archive.extract` and
`archive.verify` into `~/Library/Services`, plus Image Viewer, which opens a
folder on the Images screen or a photo in the viewer. They appear under Quick
Actions in the Finder context menu and accept a multiple selection. Results
arrive through Notification Center, since a quick action has nowhere else to
report.

Every entry starts with `Turink-Toys` so the actions sit together among those
other apps install, followed by the title its task manifest declares, and stays
English in every language. A quick action names the command it runs, so the
menu, the reference and the command line all answer to one name. The Image
Viewer action finds the app by its bundle identifier; set `TURINK_TOYS_APP_ID`
to choose between a release and a development build.

The installer removes every name an action has previously been installed under,
so upgrading from a release that named the bundle differently replaces the entry
instead of leaving a second one in the menu.

Pass `uninstall` to remove them. Assign keyboard shortcuts under System
Settings > Keyboard > Keyboard Shortcuts > Services.

## Development

```bash
npm install
node packages/cli/src/main.js --help
npm test
```

| Package | Contents |
|:---|:---|
| `packages/core` | Task kernel and implementations. No user interface dependencies |
| `packages/cli` | Command line front end |
| `packages/app` | Electron main process and renderer |
| `packages/core/src/i18n` | Interface translations |
| `packages/app/assets` | Icon sources |

The scroll helper is written in Swift and compiled with the Command Line Tools,
without an Xcode project. `npm run bundle` builds it; running from source needs
it built once:

```bash
npm run helpers
```

Icons are drawn as SVG and rasterised by Electron, which is already a
dependency, so no image toolchain is required:

```bash
npm run icons
```

That writes `packages/app/assets/generated/`, holding the `.icns` for packaging,
a PNG for the Dock while running from source, and the menu bar template images.
Regenerate it after editing either SVG.

Adding a task means creating one manifest under `packages/core/src/tasks/` and
requiring it from `packages/core/src/index.js`. The argument parser, the usage
output, the help text and the window's input form all read from the manifest,
so no other file changes.

Requires macOS and Node.js 20 or later.

## Android app

`android/` is a Kotlin and Jetpack Compose app for Android 10 or later,
package `com.turink.toys`. It is a shell that hosts small tools, each of which
runs on its own:

| Tool | What it does |
|:---|:---|
| DirectBridge | Shares the phone's mobile data with a Mac, iPad or Windows PC without root, through a Wi-Fi Direct group and an HTTP and SOCKS5 proxy on port 8282 inside the phone. Records each device's usage by hour for a year, and charts it by hour and by day. Can cap each device's mobile data per day, and can disconnect a device and keep it from reconnecting for a while. On the Mac, the desktop app's proxy tunnel is the matching client; on Windows, [`windows/`](windows/) is |
| NeuroReson | Plays binaural beats through headphones for rest and focus, with presets, a timer and media controls. It is a wellness tool, not a medical device |

The home screen lists the tools with their state and a primary action, and a
strip at the top shows whatever is running. Each tool also gets its own
notification and app shortcuts, both calling the same actions. Settings choose
which tools are shown, at least one, and in what order. The interface is in
Korean and English and follows the system's per-app language setting.

The app checks for a new version whenever it is opened, and on request in
Settings. If there is one it says so on the home screen, downloads the APK from
the GitHub release when asked to, checks its size, SHA-256, version and
signature, and hands it to Android to install. Android asks once to allow the
app to install packages. Development builds are signed differently and cannot be
updated this way.

Download: [turink-toys-android.apk](https://github.com/reinlainer/turink-toys/releases/download/android-latest/turink-toys-android.apk)
(always the newest version). The [android-latest](https://github.com/reinlainer/turink-toys/releases/tag/android-latest)
release shows its version and SHA-256.

### Building

Requires JDK 17 and the Android SDK (set `sdk.dir` in `android/local.properties`
or `ANDROID_HOME`).

```bash
cd android
./gradlew testDebugUnitTest      # unit tests for the shell and every tool
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

| Module | Contents |
|:---|:---|
| `android/core` | The tool contract, shell colours and motion, shared components, the open-tool intent and notification helpers |
| `android/app` | The shell: home, settings, about, app shortcuts and the tool list |
| `android/tools/directbridge` | DirectBridge: the sharing service, proxy, screens, notification |
| `android/tools/neuroreson` | NeuroReson: the playback service, tone synthesis, screens, media notification |

Adding a tool means a new module under `android/tools/` that implements
`Tool` from `core` (name, colour, status line, quick actions, a screen and
optional settings) and one line in `android/app/.../Tools.kt`. The home screen,
settings and shortcuts pick it up from there.

### Releasing

The Android app is versioned on its own, in `android/app/build.gradle.kts`,
and marked with `android-v*` tags. Those tags do not match the `v*` pattern of
the macOS release workflow. Signing keys and their passwords never go into the
repository; `*.jks`, `*.keystore` and `keystore.properties` are ignored.

The signed APK is published twice: in the release of its own `android-v*` tag,
and in the `android-latest` release as `turink-toys-android.apk`, which the
website links to and each version replaces. Create both with `--latest=false`:
the macOS app reads GitHub's latest release to check for updates, so that has to
stay a macOS release.

The app reads `turink-toys-android.json` in `android-latest` to find new
versions. Make it from the release build, with what changed in both languages:

```bash
node scripts/android-update-info.js --ko "달라진 점" --en "What changed"
```

It points at the APK of the `android-v*` release, so publish that release first,
then replace both files in `android-latest`.

## Windows client

`windows/` is DirectBridge for Windows: the macOS app's proxy tunnel
(`packages/core/src/tasks/tunnel/`) ported to Windows PowerShell. While the PC
is connected to the DirectBridge phone's Wi-Fi it sends all IPv4 traffic to the
phone's SOCKS5 proxy, and it puts the network back when the phone is gone. It
has a tray icon, a settings window and a command line, and nothing needs to be
compiled.

```powershell
cd windows\DirectBridge
powershell -ExecutionPolicy Bypass -File prepare.ps1   # fetches tun2socks, Wintun and the typeface, checks SHA-256
powershell -ExecutionPolicy Bypass -File tests.ps1     # checks that do not touch the machine
.\directbridge.cmd install                            # asks for administrator approval once
```

Tested on a Windows 11 x64 laptop that also had a wired connection. A PC with
Wi-Fi only, waking from sleep, Windows 10 and ARM64 are untested. The parts,
rules and limits are in [`windows/README.md`](windows/README.md) (Korean).

## License

MIT
