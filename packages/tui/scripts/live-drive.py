#!/usr/bin/env python3
"""
Drive the TUI against a LIVE host over a real pty, and check what it drew.

## WHY A SCRIPT AND NOT JUST TYPING

Task 14 asks for the TUI to be driven interactively against both Hercules
systems. An agent has no terminal, so "interactively" has to mean a pty with a
keystroke script -- and that is better than hand-typing anyway, because the two
things that go wrong here are both timing-sensitive and need to be reproducible:

- **The keyboard is locked until the host writes** (`AwaitingFirstWrite`), so
  anything typed too early is correctly refused and looks like a broken client.
  Every step therefore waits for TEXT THE HOST SENT, never for a fixed delay.
- **An account left logged on is a trap on BOTH hosts.** VM RECONNECTS rather than
  refusing, landing at `CP READ` where every command goes to CP; MVS answers
  `IKJ56425I LOGON REJECTED, USERID ... IN USE` and needs an operator to clear it.
  Quitting the TUI does NOT log off, so a flow that fails partway leaves the
  account held. This script therefore always attempts its logoff steps, and says
  whether it got there.

## YOU CANNOT GREP THE OUTPUT STREAM -- RECONSTRUCT THE SCREEN

**This is the bug that made the first version of this script report a false
failure**, and it is inherent to the thing being tested. `TerminalRenderer` emits
only CHANGED cells, so the text on screen is NOT a contiguous byte string in the
output: a redrawn `USERID` can arrive as `USER`, a cursor-position escape, then
`ID`, because the two halves were dirty and the middle was not. Substring
searching the stream therefore misses text that is plainly on the screen -- it
found the panel during the initial full paint and lost it on every later diff.

So this parses the ANSI stream into a 25x80 grid and searches THAT. Which is also
the stronger test: it verifies what a user would actually see, and it lets the
per-cell foreground colors be compared against the CLI's `ScreenJson`.

## THE PASSWORD IS NOT IN THIS FILE

Pass it in the environment. MVS 3.8j echoes it to the screen UNMASKED, so it lands
in the raw capture under /tmp; redact before committing any of it.

Usage:
  TN3270_PASSWORD=<password> python3 packages/tui/scripts/live-drive.py tk5
  TN3270_PASSWORD=CMSUSER python3 packages/tui/scripts/live-drive.py vm
  TN3270_PASSWORD=CMSUSER python3 packages/tui/scripts/live-drive.py vmclick   # mouse click 1
  TN3270_PASSWORD=<password> python3 packages/tui/scripts/live-drive.py tk5click   # mouse click 1, ISPF
"""

import os
import pty
import re
import select
import struct
import sys
import termios
import fcntl
import time

CTRL_R, CTRL_C, CTRL_BRACKET, CR = b"\x12", b"\x03", b"\x1d", b"\r"
PF3 = b"\x1bOR"          # tput kf3; ISPF END
ROWS, COLS = 25, 80

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__)))))


class AnsiScreen:
    """
    Just enough of a terminal to reconstruct what the TUI drew.

    Handles what TerminalRenderer actually emits and nothing more: absolute cursor
    positioning, SGR (recorded per cell, for the color comparison), erase-to-EOL,
    erase-screen, and the alternate-buffer switches. Anything else is skipped
    rather than guessed at -- an unrecognized sequence here would silently corrupt
    the grid, so `unknown` is counted and reported.
    """

    def __init__(self):
        self.grid = [[" "] * COLS for _ in range(ROWS)]
        self.fg = [[None] * COLS for _ in range(ROWS)]
        self.row = self.col = 0
        self.cur_fg = None
        self.cur_rev = False
        self.rev = [[False] * COLS for _ in range(ROWS)]
        self.unknown = 0
        self.pending = b""

    def feed(self, chunk):
        """
        ## AN ESCAPE SEQUENCE CAN BE SPLIT ACROSS TWO READS, AND THAT MUST BE BUFFERED
        #
        A socket read boundary has nothing to do with sequence boundaries, so a
        chunk can end on a bare `\\x1b` with `[38;5;188;48;5;59m` arriving next
        time. The first version of this parser handled each chunk independently:
        the trailing ESC failed to match, was counted `unknown` and skipped, and
        the following chunk's parameters were then written into the grid AS TEXT.
        The symptom was a line of the ISPF panel reading a literal
        `[38;5;188;48;5;59m  Summary of changes made in TK5`.
        #
        That is a defect in THIS HARNESS, not in the TUI -- the client emitted a
        perfectly good sequence -- but it corrupts the grid the assertions read, so
        it could just as easily have produced a false failure as a visible oddity.
        Incomplete tails are therefore held over to the next call.
        """
        data = self.pending + chunk
        self.pending = b""
        # If the tail looks like the start of an unfinished escape sequence, hold it.
        m = re.search(rb"\x1b\[?[0-9;?]*$", data)
        if m and m.start() > len(data) - 12:
            self.pending = data[m.start():]
            data = data[:m.start()]
        i, n = 0, len(data)
        while i < n:
            b = data[i]
            if b == 0x1B:
                # OSC (\x1b]...BEL or ST) -- cursor color, and its reset. Consumed
                # rather than counted: the client legitimately emits these, and an
                # `unknown` counter that always shows noise is a counter nobody reads.
                osc = re.match(rb"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", data[i:])
                if osc:
                    i += osc.end()
                    continue
                # DECSCUSR, `\x1b[<n> q` -- note the SPACE before the final byte, which
                # the CSI pattern below will not match.
                cursor = re.match(rb"\x1b\[[0-9;]* q", data[i:])
                if cursor:
                    i += cursor.end()
                    continue
                m = re.match(rb"\x1b\[([0-9;?]*)([A-Za-z])", data[i:])
                if not m:
                    self.unknown += 1
                    i += 1
                    continue
                params, final = m.group(1), m.group(2)
                if final == b"H":
                    parts = params.split(b";")
                    self.row = max(0, int(parts[0] or 1) - 1)
                    self.col = max(0, int(parts[1] or 1) - 1) if len(parts) > 1 else 0
                elif final == b"m":
                    ps = [x for x in params.split(b";") if x != b""]
                    if not ps or b"0" in ps[:1]:
                        self.cur_fg = None
                        self.cur_rev = False
                    mm = re.search(rb"38;5;(\d+)", params)
                    if mm:
                        self.cur_fg = int(mm.group(1))
                    if b"7" in ps:
                        self.cur_rev = True
                    if b"27" in ps:
                        self.cur_rev = False
                elif final == b"K":
                    if self.row < ROWS:
                        for c in range(self.col, COLS):
                            self.grid[self.row][c] = " "
                elif final == b"J":
                    self.grid = [[" "] * COLS for _ in range(ROWS)]
                elif final in (b"h", b"l"):
                    pass
                else:
                    self.unknown += 1
                i += m.end()
                continue
            if b in (0x0D, 0x0A):
                if b == 0x0D:
                    self.col = 0
                else:
                    self.row = min(ROWS - 1, self.row + 1)
                i += 1
                continue
            if 0x20 <= b <= 0x7E:
                if self.row < ROWS and self.col < COLS:
                    self.grid[self.row][self.col] = chr(b)
                    self.fg[self.row][self.col] = self.cur_fg
                    self.rev[self.row][self.col] = self.cur_rev
                self.col += 1
                if self.col >= COLS:
                    self.col = 0
                    self.row = min(ROWS - 1, self.row + 1)
                i += 1
                continue
            i += 1

    def text(self):
        return "\n".join("".join(r) for r in self.grid)

    def colors(self):
        seen = {}
        for r in range(ROWS - 1):            # exclude the status row
            for c in range(COLS):
                if self.grid[r][c] != " ":
                    seen[self.fg[r][c]] = seen.get(self.fg[r][c], 0) + 1
        return seen


def flow_tk5(pw, user):
    return [
        ("Hercules banner or VTAM panel", ["TK5", "Logon", "Terminal"], CTRL_R + CTRL_C),
        ("VTAM USS logon panel", ["Logon"], user.encode() + CR),
        ("password prompt", ["PASSWORD", "password"], pw.encode() + CR),
        ("logon banner", ["LOGON IN PROGRESS", "Welcome", "***"], CR),
        # TSO shows TWO more-output prompts before ISPF: the welcome banner, then a
        # FORTUNE COOKIE. The first version of this flow sent one Enter and timed
        # out staring at ASCII cat art, which record-mvs.txt had documented all
        # along ("A fortune cookie, and another ***").
        #
        # DISMISS EVERY more-output PROMPT, however many there are. A fixed settle
        # then one Enter was not enough: the count is not fixed (welcome banner,
        # then a FORTUNE COOKIE, and the fortune's own `***`), and a settle can fire
        # the Enter before the next screen has even arrived. `"DRAIN***"` loops until
        # no `***` remains, which is the only form that does not depend on counting.
        ("dismiss more-output prompts", "DRAIN***", None),
        ("ISPF primary option menu", ["USERID", "BROWSE", "Primary Option"],
         (b"T" + CR) if os.environ.get("TN3270_TUTORIAL") else (b"X" + CR)),
        # Paging the Tutorial is where the SGR-accumulation mottling showed up: its
        # title bar is the only reverse-video run either host sends.
        ("tutorial page 1", ["Tutorial", "tutorial"], CR),
        ("tutorial page 2", None, CR),
        ("tutorial page 3", None, PF3),
        ("back out of the tutorial", None, PF3),
        ("at the menu or READY", None, b"X" + CR),
        ("TSO READY", ["READY", "CLST"], b"LOGOFF" + CR),
        ("logged off", ["LOGGED OFF", "Logon", "RUNNING"], None),
    ]


def flow_vm(pw, user):
    """
    The FIRST Enter is consumed dismissing the all-protected banner and its text is
    discarded, so two are sent before typing anything -- typing LOGON as the first
    input throws it away and puts everything after off by one, the bug that cost an
    earlier session three false failures.
    """
    # ⚠️ NEVER MATCH THE BARE STRING "CMS" HERE. The screen echoes `LOGON CMSUSER`,
    # so "CMS" matches the USERID and fires the step before CMS is anywhere near
    # ready. That is what happened on the second VM run: steps 5 and 6 both matched
    # on `CMSUSER`, the Clear went in early, and `QUERY DISK A` reached CP instead of
    # CMS -- which answered `DISK NOT LOGGED ON` and looked like a client fault.
    # Match `Ready;` (the CMS prompt) or `MORE...` or `CP READ` instead.
    return [
        ("connect banner", ["VM/370", "ONLINE", "370"], CR),
        ("dismiss banner", ["VM/370", "ONLINE", "370"], CR),
        ("at CP READ", ["CP READ", "VM/370"], f"LOGON {user}".encode() + CR),
        ("password prompt", ["PASSWORD", "password", "ENTER"], pw.encode() + CR),
        ("logged on", ["LOGON AT", "LOGMSG"], CR),
        # CLEAR BEFORE TYPING, NOT AFTER. The CMS logon ends in MORE..., where the
        # host silently EATS input -- documented in HANDOFF.md as what swallowed a
        # LOGOFF and left an account logged on. An earlier version of this flow sent
        # QUERY DISK A first and cleared afterwards, so the QUERY was eaten and the
        # step timed out on a screen that plainly read `MORE...`. The client was
        # transmitting correctly the whole time; the ORDER was wrong.
        ("CMS logon complete (MORE...)", ["MORE...", "Ready;"], CTRL_C),
        # Prove which machine is reading: `Ready;` means CMS, `?CP: QUERY` means we
        # are at CP READ on a reconnected session and the run is void.
        ("cleared, at a prompt", None, b"QUERY DISK A" + CR),
        ("QUERY answered by CMS", ["LABEL", "Ready;", "?CP", "NOT LOGGED"], CTRL_C),
        ("cleared again", None, b"LOGOFF" + CR),
        ("logged off", ["LOGOFF AT", "CONNECT=", "VM/370"], None),
    ]


def find_typed(screen, text):
    """(row, col) of `text` on the reconstructed grid, 0-based; None if absent or not unique."""
    hits = [(r, line.index(text)) for r, line in enumerate(screen.text().split("\n"))
            if text in line]
    return hits[0] if len(hits) == 1 else None


def flow_vm_click(pw, user):
    """
    CLICK 1 MOVES THE CURSOR, PROVED BY CMS (Task 14 of the mouse-clicks plan, 2026-12-23).

    Type `QXERY DISK A` WITHOUT Enter, click the `X`, type `U`, Enter. If the click put the cursor
    on the `X`, the `U` overtypes it and CMS runs `QUERY DISK A`, answering with its disk table
    (`... A   R/W ...`). If the click did nothing, the `U` lands after the `A` and CMS is asked
    `QXERY DISK AU`, which it refuses as an unknown command. THE SAME KEYSTROKES WITHOUT THE CLICK
    are run first as the control, so the two replies are seen to differ on this host on this day
    rather than assumed to.

    ## THE CLICK'S COORDINATES ARE READ OFF THE SCREEN, NOT ASSUMED

    `click_x` finds `QXERY DISK A` in the grid this harness reconstructs from what the TUI DREW, and
    clicks the cell after its `Q`. Grid row/column are terminal row/column, so the SGR report is
    `\x1b[<0;col+1;row+1M` then `...m` -- a press and its release, as a real terminal sends them
    (the TUI acts on the release; the press only records its button). This is independent of where
    the TUI placed the 3270 screen inside the terminal: the grid IS the terminal.

    ## EVERY JUDGED STEP WAITS FOR A NEW OCCURRENCE

    `new: True` matches a needle only when it occurs MORE often than it did just before the
    previous step's keystrokes went out, so a reply left from an earlier command cannot satisfy a
    later one. And the needles are host replies only: `R/W` and `nknown` are in nothing this flow
    types, so the TUI's own echo of the command line cannot fire a step.

    The logon is `flow_vm`'s, for its reasons, except that `RECONNECTED` is accepted (a held
    CMSUSER reconnects) and the run REPORTS which one it saw. `QUERY DISK A` is then sent once,
    plainly, as `flow_vm`'s proof that CMS rather than CP is reading; `?CP` voids the run.
    """
    def click_x(screen):
        at = find_typed(screen, "QXERY DISK A")
        if at is None:
            return None                       # reported by the caller as a failed check
        row, col = at[0], at[1] + 1           # the X
        x, y = col + 1, row + 1
        return f"\x1b[<0;{x};{y}M\x1b[<0;{x};{y}m".encode()

    replies = ["R/W", "R/O", "nknown", "NKNOWN", "?CP", "NOT LOGGED"]
    return [
        ("connect banner", ["VM/370", "ONLINE", "370"], CR),
        ("dismiss banner", ["VM/370", "ONLINE", "370"], CR),
        ("at CP READ", ["CP READ", "VM/370"], f"LOGON {user}".encode() + CR),
        ("password prompt", ["PASSWORD", "password", "ENTER"], pw.encode() + CR),
        ("logged on", ["LOGON AT", "RECONNECTED", "LOGMSG"], CR, {"report": True}),
        ("CMS logon complete (MORE...)", ["MORE...", "Ready;"], CTRL_C),
        ("cleared, at a prompt", None, b"QUERY DISK A" + CR),
        ("QUERY answered by CMS", replies, CTRL_C, {"expect": "R/W", "new": True}),
        # ---- THE CONTROL: the same keys, no click ----
        ("cleared for the control", None, b"QXERY DISK A"),
        ("control typed", None, b"U" + CR),
        ("control answered", replies, CTRL_C, {"expect": "nknown", "new": True, "ci": True}),
        # ---- THE CLICK ----
        ("cleared for the click", None, b"QXERY DISK A"),
        ("typed, now click the X", None, click_x, {"click": True}),
        ("clicked, now overtype", None, b"U" + CR),
        ("clicked command answered", replies, CTRL_C, {"expect": "R/W", "new": True}),
        ("cleared for logoff", None, b"LOGOFF" + CR),
        ("logged off", ["LOGOFF AT", "CONNECT="], None),
    ]


END = b"\x1b[4~"            # the TUI's EraseEOF (vt220 Select/End)
HOME = b"\x1b[H"            # Home: the first unprotected field, ISPF's Command ===>
# Erase all three of RFE DSLIST's input fields (Command, prefix, volume, in Tab order), then Home.
CLEAN = HOME + END + b"\t" + END + b"\t" + END + HOME


def flow_tk5_click(pw, user):
    """
    CLICK 1 MOVES THE CURSOR, PROVED BY ISPF ON MVS 3.8j (TK5, 2026-12-23).

    ISPF option 3.4 on TK5 is RFE's DSLIST panel. It has two input fields that matter here: the
    `Command ===>` line (row 1 from 0) and `Data set name prefix ==>` (row 8), and ISPF puts the
    cursor in the PREFIX field when the panel opens -- measured, not assumed: terminal row 9,
    column 32 (1-based). A click there would prove nothing, so every attempt first sends `CLEAN`:
    EraseEOF in all three input fields (Command, prefix, volume) and then Home, which leaves the
    cursor in the Command field (row 2, column 15, logged by the `cursor` option). The erasing is
    needed: ISPF keeps the last prefix AND volume in the profile, and a leftover volume answers
    `Volume cannot be accessed` instead of a list (measured, after a mistyped scratch run).

    Then `HERC01`, Enter. With NO click it lands on the Command line, and RFE answers
    `Invalid command` in the panel's title bar. With a click on the prefix field's first cell it
    lands in the prefix field, and RFE lists HERC01's data sets (`HERC01.` names). The control
    runs first, the same keys without the click, so the two replies are seen to differ on this
    host on this day.

    `click_prefix` reads the prefix field's position off the grid the harness rebuilt from what
    the TUI drew: the cell after `==>` is the field's attribute byte, so the first input cell is
    one further on. `HERC01.` is in nothing this flow types, and `new` counts only fresh
    occurrences.

    The header's warning stands: treat the raw capture and panel dump as holding the password,
    although on 2026-12-23 neither did (checked). `IKJ56425I ... IN USE` (a held HERC01) ABORTS
    the run (the `abort` option) rather than typing on: only an operator can clear it.
    """
    def click_prefix(screen):
        label = "Data set name prefix ==>"
        at = find_typed(screen, label)
        if at is None:
            return None
        row, col = at[0], at[1] + len(label) + 1     # past the attribute byte
        x, y = col + 1, row + 1
        return f"\x1b[<0;{x};{y}M\x1b[<0;{x};{y}m".encode()

    replies = ["HERC01.", "Invalid command", "nvalid", "cannot", "not found", "No data"]
    return [
        ("Hercules banner or VTAM panel", ["TK5", "Logon", "Terminal"], CTRL_R + CTRL_C),
        ("VTAM USS logon panel", ["Logon"], user.encode() + CR),
        ("password prompt", ["PASSWORD", "password"], pw.encode() + CR),
        ("logon banner", ["LOGON IN PROGRESS", "Welcome", "***", "IN USE"], CR,
         {"abort": ["IN USE"]}),
        ("dismiss more-output prompts", "DRAIN***", None),
        ("ISPF primary option menu", ["USERID", "BROWSE", "Primary Option"], b"3.4" + CR),
        ("RFE DSLIST panel", ["DSLIST", "Data set name prefix"], CLEAN, {"cursor": True}),
        # ---- THE CONTROL: the same keys, no click ----
        ("fields erased, cursor at Command", None, None, {"cursor": True}),
        ("typing at Command", None, b"HERC01" + CR),
        ("control answered", replies, PF3, {"expect": "Invalid command", "new": True}),
        # Reopen the panel, so the click starts from the same fresh panel as the control and the
        # control's `Invalid command` is not still on screen for the click's reply to be judged by.
        ("back at the utility menu for the click", ["Utility selection"], b"4" + CR),
        # ---- THE CLICK ----
        ("RFE DSLIST panel again", ["Data set name prefix"], CLEAN, {"cursor": True}),
        ("fields erased again, cursor at Command", None, None, {"cursor": True}),
        ("now click the prefix field", None, click_prefix, {"click": True}),
        ("clicked, now type", None, b"HERC01" + CR),
        ("clicked list answered", replies, PF3, {"expect": "HERC01.", "new": True}),
        # ---- OUT: the list, 3.4, the utility menu, then X from the primary menu ----
        ("back at 3.4", ["Data set name prefix"], PF3),
        ("back at the utility menu", ["Utility selection"], PF3),
        ("back at the primary menu", ["Primary option", "primary option"], b"X" + CR),
        ("TSO READY", ["READY", "CLST"], b"LOGOFF" + CR),
        ("logged off", ["LOGGED OFF", "Logon", "RUNNING"], None),
    ]


# The transfer form's own keystrokes. Written as named constants because a bare
# b"\x14" in a flow reads as noise, and because the ARROW form matters: the form
# accepts CSI and SS3 alike, and this harness deliberately sends CSI (what a real
# xterm sends with DECCKM off) so the live run exercises the same spelling a user
# would produce rather than the one the unit tests favor.
CTRL_T = b"\x14"            # opens/closes the transfer form
TAB = b"\t"
RIGHT = b"\x1b[C"           # CSI C: next value of a cycle field
ESC = b"\x1b"


def flow_vm_transfer(pw, user):
    """
    THE FIRST LIVE RUN OF THE TRANSFER FORM. The oracle is
    `packages/cli/scripts/transfer-vm.txt`: the form must produce the same transfer
    the CLI's `Transfer()` does, so this sends a binary up and reads it back, and the
    CALLER compares bytes. A status line that says "complete" proves nothing -- a
    transfer that reports success and writes a wrong file is the failure mode here.

    Everything up to `Ready;` is `flow_vm`'s logon, unchanged and for its reasons --
    see its comments on why two Enters come first and why "CMS" must never be matched
    as a bare string.

    ## THE KEYSTROKE COUNTS ARE DERIVED, NOT GUESSED

    Field order is `direction host localFile hostFile mode exist cr recfm lrecl
    blksize` (`TRANSFER_FIELDS`). On a fresh RECEIVE form, `recfm`/`lrecl`/`blksize`
    are inapplicable (send-only) and `cr` is inapplicable (binary mode), so Tab visits
    only `direction host localFile hostFile mode exist` -- which is why the send below
    sets Direction FIRST and then counts Tabs against the longer list that reveals.
    Getting this wrong is silent: a path typed into the wrong field is a valid string.

    ## WHY `ERASE` FIRST

    `Exist=keep` is the default and the engine refuses a receive onto a file that
    exists -- correctly. The host file is erased before the send so a leftover from a
    previous run cannot make the upload look successful, and the local download target
    is removed by the caller for the same reason.
    """
    host_file = os.environ.get("TN3270_HOSTFILE", "FORM TEST A")
    src = os.environ.get("TN3270_SRC", "/tmp/form-src.bin")
    back = os.environ.get("TN3270_BACK", "/tmp/form-back.bin")
    return [
        ("connect banner", ["VM/370", "ONLINE", "370"], CR),
        ("dismiss banner", ["VM/370", "ONLINE", "370"], CR),
        ("at CP READ", ["CP READ", "VM/370"], f"LOGON {user}".encode() + CR),
        ("password prompt", ["PASSWORD", "password", "ENTER"], pw.encode() + CR),
        ("logged on", ["LOGON AT", "LOGMSG"], CR),
        ("CMS logon complete (MORE...)", ["MORE...", "Ready;"], CTRL_C),
        # PROOF OF STATE, exactly as the CLI oracle does it: `Ready;` means CMS and the
        # run counts, `?CP: QUERY` means a reconnected machine and the run is VOID.
        ("cleared, at a prompt", None, b"QUERY DISK A" + CR),
        ("QUERY answered by CMS", ["LABEL", "Ready;", "?CP", "NOT LOGGED"], CTRL_C),
        # Clear the host file so a leftover cannot fake a successful upload.
        ("cleared for ERASE", None, f"ERASE {host_file}".encode() + CR),
        # MEASURED, and the first run timed out on it: CMS answers a failed ERASE with
        # `Ready(00028);` -- the RETURN CODE in parentheses -- and `File 'X' not found.` in
        # MIXED case. `Ready;` and `NOT FOUND` both miss. Match the case-insensitive stems.
        ("ERASE done", ["Ready", "not found"], CTRL_C),

        # ---- THE SEND, through the form ----
        ("at a prompt for the send", None, CTRL_T),
        # Direction -> send. That reveals Recfm (and Lrecl once Recfm is set), which is
        # why every later Tab count is computed on the send form and not the receive one.
        ("form open for the send", ["File Transfer", "Direction"], RIGHT),
        # Host stays `tso`?  No: VM needs the vm dialect, so Tab once and cycle.
        ("direction is send", None, TAB + RIGHT),
        # localFile, hostFile. CMS names contain spaces and the form takes them
        # literally -- there is no argument splitter in this path, which is the one
        # place the form is EASIER than the CLI (`HostFile="RT TEST A"` there).
        ("host is vm", None, TAB + src.encode() + TAB + host_file.encode()),
        ("both names typed", None, CR),
        # A CUT transfer of 249 bytes is a handful of frames; the form shows progress
        # and then a final line. Match either the success text or the failure, so a
        # failure is REPORTED rather than timing out into an ambiguous log.
        ("send finished", ["bytes transferred", "Attn or Clear", "Transfer():",
                           "file exists", "cannot read"], ESC),

        # ---- Prove the host really has it ----
        ("form closed after send", None, CTRL_C),
        ("cleared for LISTFILE", None, f"LISTFILE {host_file} (DATE".encode() + CR),
        ("LISTFILE shows the file", ["FORM", "TEST", "NOT FOUND"], CTRL_C),

        # ---- THE RECEIVE, through the form ----
        ("at a prompt for the receive", None, CTRL_T),
        # Direction stays `receive`, so Tab once to Host and cycle it to vm, then the
        # two names. Exist stays `keep`; the caller deletes the local file first, which
        # is what makes the engine's own refusal a real check rather than a nuisance.
        ("form open for the receive", ["File Transfer", "Direction"], TAB + RIGHT),
        ("host is vm again", None, TAB + back.encode() + TAB + host_file.encode()),
        ("both names typed again", None, CR),
        ("receive finished", ["bytes transferred", "Attn or Clear", "Transfer():",
                              "file exists", "cannot read"], ESC),

        # ---- Clean up and log off, so the next run is not handed the trap ----
        ("form closed after receive", None, CTRL_C),
        ("cleared for cleanup", None, f"ERASE {host_file}".encode() + CR),
        ("cleanup done", ["Ready", "not found"], CTRL_C),
        ("cleared for logoff", None, b"LOGOFF" + CR),
        ("logged off", ["LOGOFF AT", "CONNECT=", "VM/370"], None),
    ]


def flow_tso_transfer(pw, user):
    """
    THE TRANSFER FORM AGAINST MVS/TSO. The oracle is the CLI round trip recorded in the
    IND$FILE design doc: a 249-byte binary sent with `Recfm=variable` and read back
    byte-identically. The form must produce the same transfer, and the CALLER compares
    bytes -- the status line says "done" either way.

    ## IND$FILE IS A PLAIN TSO COMMAND, RUN FROM `READY`

    TK5's IND$FILE is Mike Rayborn's Free File Transfer Program 2.0.5, installed from the
    CBT disks. Its usage text is `IND$FILE {GET|PUT} 'dataset.name' options`, i.e. an
    ordinary TSO command -- so this flow leaves ISPF with `X` and transfers from `READY`,
    exactly where `packages/cli/scripts` drove it. No ISPF panel is involved.

    ## THREE TSO FACTS THAT ARE NOT GUESSES

    1. **`Recfm=variable`, never `fixed`.** Fixed PADS to the record boundary: the same
       249-byte payload came back as 320 bytes -- 249 plus 71 nulls -- because a
       fixed-record dataset cannot record that its last record was short. Correct
       behavior, and it fails a byte comparison.
    2. **TSO quoting is SEMANTIC.** Unquoted `FORMV.BIN` gets the userid prepended, so it
       becomes `HERC01.FORMV.BIN`; quoted `'HERC01.FORMV.BIN'` is absolute. The form passes
       the name through verbatim (as x3270 does), so both are legal and only the operator
       knows which is meant. This flow sends UNQUOTED and receives QUOTED, matching the
       CLI run it is checked against -- which also exercises both forms in one session.
    3. **Reach a real LOGOFF.** TSO holds a userid otherwise and the next attempt draws
       `IKJ56425I LOGON REJECTED, USERID IN USE`, which looks exactly like a failure of the
       thing being tested. The teardown below always tries.

    ## DELETE FIRST, AND WHY IT IS NOT OPTIONAL

    `Exist=keep` is the default and the engine refuses a receive onto an existing local
    file -- correctly. The HOST dataset is deleted before the send so a leftover from an
    earlier run cannot make a failed upload look successful. TSO's DELETE wants the quoted
    form to be unambiguous about the userid.
    """
    src = os.environ.get("TN3270_SRC", "/tmp/form-src.bin")
    back = os.environ.get("TN3270_BACK", "/tmp/form-back-tso.bin")
    # Unquoted for the send (TSO prepends the userid), quoted for the receive and the
    # DELETE, which is the same pair the CLI round trip used.
    ds_plain = os.environ.get("TN3270_DSN", "FORMV.BIN")
    ds_full = f"'{user}.{ds_plain}'"
    return [
        ("Hercules banner or VTAM panel", ["TK5", "Logon", "Terminal"], CTRL_R + CTRL_C),
        ("VTAM USS logon panel", ["Logon"], user.encode() + CR),
        ("password prompt", ["PASSWORD", "password"], pw.encode() + CR),
        ("logon banner", ["LOGON IN PROGRESS", "Welcome", "***"], CR),
        # TSO shows TWO more-output prompts before ISPF -- the welcome banner and a FORTUNE
        # COOKIE -- and the count is not fixed, so drain rather than counting Enters.
        ("dismiss more-output prompts", "DRAIN***", None),
        # Leave ISPF for READY, which is where IND$FILE runs.
        ("ISPF primary option menu", ["USERID", "BROWSE", "Primary Option"], b"X" + CR),
        ("at TSO READY", ["READY", "CLST"], f"DELETE {ds_full}".encode() + CR),
        # Either outcome is fine: deleted, or not there to begin with.
        ("DELETE answered", ["READY", "NOT IN CATALOG", "IDC", "ENTRY"], None),

        # ---- THE SEND, through the form ----
        ("at READY for the send", None, CTRL_T),
        # Direction -> send. Host STAYS `tso`, which is the default -- the opposite of the
        # VM flow, and the reason this is a separate flow rather than a parameter.
        ("form open for the send", ["File Transfer", "Direction"], RIGHT),
        # Tab past Host (leaving it tso) to localFile, then hostFile.
        ("direction is send", None, TAB + TAB + src.encode() + TAB + ds_plain.encode()),
        # Recfm=variable, and Lrecl after it. From the send form the order is
        # ... mode exist [cr] recfm lrecl blksize; cr is skipped in binary mode, so from
        # hostFile it is Tab x3 to recfm (mode, exist, recfm), then RIGHT twice for
        # variable (unset -> fixed -> variable), then Tab to lrecl.
        ("both names typed", None, TAB + TAB + TAB + RIGHT + RIGHT),
        ("recfm set", None, TAB + b"1024"),
        ("lrecl typed", None, CR),
        ("send finished", ["bytes transferred", "Attn or Clear", "Transfer():",
                           "file exists", "cannot read", "restart with"], ESC),

        # ---- Prove the host really has it ----
        ("form closed after send", None, CTRL_C),
        ("at READY for LISTDS", None, f"LISTDS {ds_full}".encode() + CR),
        ("LISTDS shows the dataset", ["RECFM", "VB", "NOT IN CATALOG", "READY"], None),

        # ---- THE RECEIVE, through the form ----
        ("at READY for the receive", None, CTRL_T),
        # Direction stays `receive`; Host stays `tso`. Tab twice to localFile, then the
        # QUOTED dataset name -- absolute, so TSO does not prepend the userid again.
        ("form open for the receive", ["File Transfer", "Direction"],
         TAB + TAB + back.encode() + TAB + ds_full.encode()),
        ("both names typed again", None, CR),
        ("receive finished", ["bytes transferred", "Attn or Clear", "Transfer():",
                              "file exists", "cannot read", "restart with"], ESC),

        # ---- Clean up and log off ----
        ("form closed after receive", None, CTRL_C),
        ("at READY for cleanup", None, f"DELETE {ds_full}".encode() + CR),
        ("cleanup done", ["READY", "NOT IN CATALOG", "IDC", "ENTRY"], b"LOGOFF" + CR),
        ("logged off", ["LOGGED OFF", "Logon", "RUNNING"], None),
    ]


FLOWS = {"tk5": ("127.0.0.1:3271", flow_tk5, "HERC01"),
         "vm": ("127.0.0.1:3270", flow_vm, "CMSUSER"),
         "vmclick": ("127.0.0.1:3270", flow_vm_click, "CMSUSER"),
         "vmxfer": ("127.0.0.1:3270", flow_vm_transfer, "CMSUSER"),
         "tsoxfer": ("127.0.0.1:3271", flow_tso_transfer, "HERC01"),
         "tk5click": ("127.0.0.1:3271", flow_tk5_click, "HERC01")}


def main():
    which = sys.argv[1] if len(sys.argv) > 1 else "tk5"
    if which not in FLOWS:
        print(f"usage: live-drive.py [{'|'.join(FLOWS)}]")
        return 2
    pw = os.environ.get("TN3270_PASSWORD")
    if not pw:
        print("set TN3270_PASSWORD")
        return 2
    target, flow_fn, default_user = FLOWS[which]
    user = os.environ.get("TN3270_USER", default_user)
    steps = flow_fn(pw, user)

    main_fd, child_fd = pty.openpty()
    fcntl.ioctl(child_fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))
    # -insecure IS MANDATORY. TLS is on by default and NEITHER Hercules system can
    # speak it, so without this the client refuses to connect and every step fails
    # against a session that was never established. Worse, a plaintext host does not
    # reject a TLS handshake -- it goes quiet -- so the symptom is a stall, not an
    # error. If this harness is ever pointed at a TLS host, drop the flag.
    argv = ["node", os.path.join(REPO, "packages/tui/dist/main.js"),
            "-insecure", "-model", "3278-2-E", "--colors", "256", target]
    pid = os.fork()
    if pid == 0:
        os.setsid()
        for fd in (0, 1, 2):
            os.dup2(child_fd, fd)
        os.close(main_fd)
        os.close(child_fd)
        os.execvpe("node", argv, dict(os.environ, TERM="xterm-256color", COLORTERM=""))
        os._exit(127)
    os.close(child_fd)

    screen = AnsiScreen()
    everything = bytearray()
    transcript, step = [], 0
    step_started = time.time()
    STEP_TIMEOUT = 40
    panels = []
    # Judged steps (`expect`): (label, wanted, hit). And the screen as it was just before the last
    # keystrokes went out, which a `new` step counts its needles against.
    checks = []
    before_send = ""

    def send_keys(label, send, opts):
        """Write a step's keys; a callable computes them from the screen (the click)."""
        nonlocal before_send
        if callable(send):
            send = send(screen)
            if send is None:
                checks.append((label, "the typed text found once on the grid", None))
                return False
        before_send = screen.text()
        os.write(main_fd, send)
        if opts.get("click"):
            transcript.append(f"    sent {send!r}")
        return True

    def drain(seconds):
        """Read for a while, keeping the screen model current."""
        end = time.time() + seconds
        while time.time() < end:
            r, _, _ = select.select([main_fd], [], [], 0.3)
            if not r:
                continue
            try:
                c = os.read(main_fd, 65536)
            except OSError:
                return
            if not c:
                return
            everything.extend(c)
            screen.feed(c)

    while step < len(steps):
        label, wait_for, send = steps[step][:3]
        opts = steps[step][3] if len(steps[step]) > 3 else {}

        # Loop Enter until TSO stops showing a more-output prompt.
        if wait_for == "DRAIN***":
            for attempt in range(8):
                drain(3.0)
                if "***" not in screen.text():
                    break
                os.write(main_fd, CR)
            transcript.append(
                f"  step {step + 1}/{len(steps)}: {label} -- drained after {attempt + 1} Enter(s)")
            panels.append((label, screen.text(), screen.colors()))
            step += 1
            step_started = time.time()
            continue

        # A step with no text to wait for: settle, then send.
        if wait_for is None:
            drain(3.5)
            transcript.append(f"  step {step + 1}/{len(steps)}: {label} -- settled")
            panels.append((label, screen.text(), screen.colors()))
            if send is not None and not send_keys(label, send, opts):
                transcript.append(f"  step {step + 1}/{len(steps)}: {label} -- COULD NOT COMPUTE KEYS")
                break
            if opts.get("cursor"):
                # Where the TUI put the terminal cursor once these keys were handled.
                drain(2.0)
                transcript.append(f"    terminal cursor after these keys: row {screen.row + 1}, col {screen.col + 1} (1-based)")
            if opts.get("click"):
                # What the TUI drew after the click: its last cursor-position escape is where it
                # put the terminal cursor, i.e. where it shows the 3270 cursor.
                drain(2.0)
                transcript.append(f"    terminal cursor after the click: row {screen.row + 1}, col {screen.col + 1} (1-based)")
            step += 1
            step_started = time.time()
            time.sleep(1.5)
            continue

        r, _, _ = select.select([main_fd], [], [], 0.4)
        if r:
            try:
                chunk = os.read(main_fd, 65536)
            except OSError:
                break
            if not chunk:
                break
            everything += chunk
            screen.feed(chunk)

        txt = screen.text()
        fold = (lambda t: t.lower()) if opts.get("ci") else (lambda t: t)

        def seen(w):
            if opts.get("new"):
                return fold(txt).count(fold(w)) > fold(before_send).count(fold(w))
            return fold(w) in fold(txt)
        if any(seen(w) for w in wait_for):
            hit = next(w for w in wait_for if seen(w))
            if hit in opts.get("abort", ()):
                transcript.append(f"  step {step + 1}/{len(steps)}: {label} -- ABORTED on {hit!r}")
                panels.append((label + " (ABORTED)", txt, screen.colors()))
                checks.append((label, "no " + hit, None))
                break
            transcript.append(f"  step {step + 1}/{len(steps)}: {label} -- MATCHED on {hit!r}")
            panels.append((label, txt, screen.colors()))
            if opts.get("cursor"):
                transcript.append(f"    terminal cursor when matched: row {screen.row + 1}, col {screen.col + 1} (1-based)")
            if "expect" in opts:
                checks.append((label, opts["expect"], hit))
            if send is not None:
                send_keys(label, send, opts)
            step += 1
            step_started = time.time()
            time.sleep(1.5)
            continue

        if time.time() - step_started > STEP_TIMEOUT:
            transcript.append(f"  step {step + 1}/{len(steps)}: {label} -- TIMED OUT")
            panels.append((label + " (TIMEOUT)", txt, screen.colors()))
            break

    # BEST-EFFORT LOGOFF, even when the flow failed partway.
    #
    # Quitting the TUI does not log off, and an account left logged on is a trap on
    # both hosts -- MVS answers IKJ56425I ... IN USE and needs an operator to clear
    # it, VM reconnects at CP READ and voids the next run. The first version of this
    # script omitted this and stranded TWO TK5 userids in one session.
    #
    # Deliberately blunt, because it has to work from whatever screen we stalled on.
    #
    # PF3, NOT `X`. `X` is only valid typed AT the ISPF Option field; sent from
    # anywhere else ISPF answers "Enter END command to terminate ISPF" and stays put
    # -- which is exactly what stranded HERC03. PF3 IS the END command and works from
    # any ISPF panel. Then Clear, because at MORE... the host silently eats input and
    # would swallow the LOGOFF itself.
    #
    # ONLY ON FAILURE. When the flow ran to completion its own last step already
    # confirmed the logoff, and running the teardown anyway typed PF3/LOGOFF into
    # the post-logoff VTAM panel -- which disturbed the screen and made the CHECK
    # fail, so a fully successful run reported `logoff NOT confirmed`. That is worse
    # than useless: the accounts were genuinely free (verified independently), so the
    # flag was training the reader to ignore it.
    logged_off = False
    if step == len(steps):
        logged_off = True
        transcript.append("  teardown: not needed, the flow logged off itself")
    elif step >= 3:                          # got as far as sending a password
        torn_from = len(everything)
        for keys in (PF3, PF3, CR, CTRL_C, b"LOGOFF" + CR, CR):
            os.write(main_fd, keys)
            drain(2.5)
        txt = screen.text()
        # The STREAM as well as the final screen: on TK5 the last Enter reaches VTAM's USS screen
        # after `HERC01 LOGGED OFF`, which answers `INPUT NOT RECOGNIZED` and paints over the
        # logoff message, so a screen-only check reported a real logoff as NOT confirmed.
        logged_off = (any(s in txt for s in ("LOGGED OFF", "LOGOFF AT", "Logon", "RUNNING", "VM/370"))
                      or b"LOGGED OFF" in bytes(everything[torn_from:]))
        transcript.append(f"  teardown: logoff {'CONFIRMED' if logged_off else 'NOT confirmed'}")
        panels.append(("after teardown", txt, screen.colors()))

    os.write(main_fd, CTRL_BRACKET)
    time.sleep(1.0)
    while True:
        r, _, _ = select.select([main_fd], [], [], 0.5)
        if not r:
            break
        try:
            c = os.read(main_fd, 65536)
        except OSError:
            break
        if not c:
            break
        everything += c
        screen.feed(c)
    time.sleep(0.3)
    try:
        os.waitpid(pid, os.WNOHANG)
    except ChildProcessError:
        pass
    after = termios.tcgetattr(main_fd)

    with open(f"/tmp/live-{which}-raw.bin", "wb") as f:
        f.write(bytes(everything))
    with open(f"/tmp/live-{which}-panels.txt", "w") as f:
        for label, txt, cols in panels:
            f.write(f"===== {label} | colors={ {k: v for k, v in cols.items()} }\n{txt}\n\n")

    print(f"=== {which} as {user}: {step}/{len(steps)} steps matched")
    for line in transcript:
        print(line)
    last_cols = panels[-1][2] if panels else {}
    print(f"foreground codes on the last panel: { {k: v for k, v in sorted(last_cols.items(), key=lambda kv: -kv[1])} }")
    # A BLANK cell in reverse video renders as a solid block of the foreground
    # color -- exactly the mottling this run is checking for.
    blocks = sum(1 for r in range(ROWS - 1) for c in range(COLS)
                 if screen.rev[r][c] and screen.grid[r][c] == " ")
    revtot = sum(1 for r in range(ROWS - 1) for c in range(COLS) if screen.rev[r][c])
    print(f"reverse-video cells: {revtot}, of which BLANK (solid blocks): {blocks}")
    print(f"unrecognized escape sequences: {screen.unknown}")
    print(f"left the alternate buffer: {b'\x1b[?1049l' in bytes(everything)}")
    print(f"ECHO restored after exit:  {bool(after[3] & termios.ECHO)}")
    print(f"logoff confirmed: {logged_off}")
    # A step that MATCHED is not a step that passed: the needle lists hold the failure replies too,
    # so a refusal is reported rather than timed out on. This is where the reply is JUDGED.
    failed = [c for c in checks if c[2] is None or c[1].lower() != c[2].lower()]
    for label, want, hit in checks:
        ok = hit is not None and want.lower() == hit.lower()
        print(f"{'PASS' if ok else 'FAIL'} {label}: wanted {want!r}, host answered {hit!r}")
    print(f"raw: /tmp/live-{which}-raw.bin ({len(everything)}B), panels: /tmp/live-{which}-panels.txt"
          f" -- BOTH MAY CONTAIN THE PASSWORD")
    return 0 if step == len(steps) and not failed else 1


if __name__ == "__main__":
    sys.exit(main())
