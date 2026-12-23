# natemail

A small Chrome extension that adds Superhuman-style split inbox and keyboard
shortcuts to regular Gmail. Everything runs inside your browser. No server, no
sign-in, and no email leaves the page.

Full plan: [docs/SPEC.md](docs/SPEC.md)

## Status

| Phase | What | State |
|---|---|---|
| 1 | Skeleton: loads in Gmail and shows "natemail loaded" | done |
| 2 | Split inbox tabs, options page | done |
| 3 | Always-in-select cursor and core keys | done |
| 4 | Sort a sender into a split, new splits | done |
| 5 | Remind me | done |
| 6 | Reading pane toggle, Cmd+K palette | done |
| 7 | Calendar invite (`b`) | done |

## Install (first time)

1. Download the code. Either:
   - **Easiest:** on the GitHub page for this repo, click the green **Code**
     button, then **Download ZIP**. Unzip it somewhere you'll keep it, for
     example `Documents/natemail`.
   - **With git:** `git clone https://github.com/notkanye108/natemail`
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (switch in the top-right corner).
4. Click **Load unpacked** and choose the `natemail` folder (the one that
   contains `manifest.json`).
5. Open or refresh Gmail. A "natemail loaded" message appears in the
   bottom-left corner for 3 seconds.

Don't delete or move the folder afterward. Chrome runs the extension from it.

## Update to a new version

1. Replace the folder's contents with the new download (or run `git pull`
   inside it).
2. Go to `chrome://extensions` and click the circular reload arrow on the
   natemail card.
3. Refresh Gmail.

## Splits

- Gmail opens on your first split (Important) instead of the whole inbox.
- Compose is the button at the right end of the tab bar (or press `c`).

- Tabs sit above the Gmail message list. Click one, or press `Tab` /
  `Shift+Tab` to move between them. Grey tabs have no rules yet.
- **Sort a sender:** on any thread, press `Shift+S`. Pick who
  (`1` just this address, `2` anyone at their domain, `3` any thread this
  address is on; `Tab` switches to another person on the thread), type a split
  name, and press `Enter`. Type a new name to create a split on the spot. A
  sender lives in one split at a time, so this moves them if needed.
- **One split per thread.** Gmail's search matches single messages and then
  shows the whole thread, so a thread with a reply from someone else used to
  show up in the new split and stay in the old one. natemail now leaves a
  thread out of a split when the people listed on its row belong to a split
  that claims first. It can only go by the names Gmail lists on the row, and
  it can't judge raw-search rules.
- **New split:** press `Shift+N`.
- Edit splits in detail: right-click the natemail icon in Chrome's toolbar (or find it
  under the puzzle-piece icon), then **Options**.
- Each email lands in exactly one tab. When an email matches two splits, the
  one with the lower **Claim order** number gets it. **Other** catches the rest.
- A tab is just a Gmail search, so you'll see that search in Gmail's search bar.

**Searching.** The split bar stays when you search (or open Sent, a label,
Snoozed). An amber chip at the start of the bar says where you are, for
example "✕ Search: invoice". Click it or press Esc to go back to the split
you were on. Tab also takes you to a split.

## Keyboard

Press `?` in Gmail for the full list. The main idea: in the message list, the
thread under the blue cursor is always selected.

| Key | Does |
|---|---|
| `j` / `k` or `↓` / `↑` | Next / previous thread (clicking a thread also moves the cursor) |
| `e` | Archive: the cursor thread, or every picked thread if you picked some |
| `f` | Forward the thread you're on (opens it first if needed) |
| `Esc` | Unpick threads; on a search, go back to your splits |
| `s` | Pick / unpick the cursor thread, to act on several at once |
| `Esc` | Unpick all |
| `Enter` / `o` | Open the thread (beside the list, with the reading pane on) |
| `h` | Remind me: snooze until a time (`tomorrow 9am`, `fri`, `3d`, `nov 20`) |
| `b` | Schedule a meeting with everyone on the thread (opens Google Calendar) |
| `Shift+L` | Show / hide Gmail's left sidebar and app icons (hidden by default) |
| `Shift+P` | Switch reading pane: thread beside the list ↔ full screen |
| `Cmd+K` (`Ctrl+K` on Windows) | Command palette: type any action or split name |
| `Shift+S` | Sort this sender into a split |
| `Shift+N` | Make a new split |
| `r` / `a` / `f` | Reply / reply all / forward, in an open thread (Gmail's own keys) |

Gmail's keyboard shortcuts must be on: Settings → See all settings → General →
Keyboard shortcuts on.

## Reading

natemail is built for Gmail's reading pane: list on the left, message on
the right (Shift+P turns the pane on).

- **Preview as you move.** Move with `j`/`k` or the arrows and the thread
  you land on opens on the right after a short pause. Archive or snooze and
  the next thread shows. Threads you only pass over aren't opened. Opening a
  list doesn't open anything by itself. A previewed thread is marked read,
  the same as pressing Enter on it. Turn it off or on in Cmd+K ("Preview as
  you move").
- **Side columns hidden.** Labels, the app icons on the left and the add-on
  icons on the right (Calendar, Keep, Tasks). Shift+L shows them again.
- **Layout report.** Cmd+K → "Copy layout report" copies a description of
  how Gmail's page is built in your browser (boxes, sizes, Gmail's button
  names). It contains no mail content. It's for fixing natemail's layout
  against your real Gmail.

## Archive

With nothing picked, `e` is your own key press and goes straight to Gmail,
so the archive happens at once. natemail hides the thread in the same
instant and makes sure only that thread is ticked.

With threads picked (`s`), `e` ticks exactly the picked threads, dims them,
and clicks Gmail's own Archive button; Gmail then takes them off the list.
If Gmail doesn't, they stay picked and a red message says what natemail saw. Picked threads are amber in natemail; their
Gmail checkboxes are ticked only at that moment, so picking doesn't disturb
the reading pane.

- Undo is Gmail's own: `z`, or the Undo link in Gmail's notice.
- Gmail removes an archived thread from the list right away. If one is
  still listed about 3 seconds later, natemail tries once more with Gmail's
  Archive button. If it's still there 8 seconds after that, the thread
  comes back, unticked, with a message saying so.

## Schedule a meeting

Press `b` on a thread. Google Calendar opens in a new tab with the subject as
the title, everyone on the thread (except you) as guests, and a link back to
the email. Pick the time, click Save, and Calendar offers to email the
invites. With the thread open, people only in Cc are included too. This
replaces Gmail's own `b` (snooze); use `h` to snooze.

## Typing right away

Press `r`, `a`, `f` or `c`, or click Reply / Forward / Compose, and start
typing at once. Gmail can take seconds to open the text box. Until it's
ready, natemail holds every key (up to 8 seconds) and types it into the box
when it opens. No key acts as a shortcut in between, and arrows don't move
the cursor. If Gmail opens the box without putting the cursor in it,
natemail does. Esc, or clicking somewhere else, stops the wait.

## Speed

- **Fast selection.** natemail ticks Gmail's checkbox for the thread you're
  on only at the moment an action needs it (`e`, `h`, `#`, a toolbar
  button), not on every move. Each tick makes Gmail redraw its toolbar, so
  moving and clicking no longer pay for two of those. Threads you pick
  with `s` work the same way. Cmd+K → "Fast selection"
  turns it off.
- **Preview opens at once** on a single step. Only a burst of moves waits
  for you to land.
- **Start-up.** natemail remembers your first split and where Gmail's side
  columns are, and applies both before Gmail draws anything. The first
  load after installing or updating still does it the slow way once.

## Remind me

Press `h`, then pick a preset with the arrow keys or type a time and press
`Enter`. natemail uses Gmail's own Snooze, so the thread comes back at that time
on every device, even with your laptop closed.

Typing works for: `2h`, `30m`, `3d`, `1w`, `5pm`, `tonight`, `tomorrow`,
`tmrw 9am`, `mon`, `friday 2pm`, `this weekend`, `next week`, `nov 20`,
`nov 20 10am`, `11/20`. With no time given, it's 8:00 AM. A plain `3` means
3 PM.

## If something breaks

Gmail changes its page layout now and then. natemail shows a red message when
it can't find what it expects. All of the Gmail-specific code is in
`src/gmail-dom.js`, so that's usually the only file that needs a fix.

## Run the tests

Needs [Node.js](https://nodejs.org) 18 or newer. From the `natemail` folder:

```
node --test
```

Optional browser checks against a fake Gmail page (needs Playwright):
`tests/e2e/run.sh`
