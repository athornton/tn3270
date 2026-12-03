### New features

- **A host list.** The GUI and the TUI read x3270's `ibm_hosts` file at launch, from beside
  `preferences.json` or beside the TUI's `tui.json`. `-hostsfile PATH` reads another file and is
  saved with the other preferences. A name from the file works wherever a host does: on the command
  line, in the Connect dialog, and at the TUI's `Host:` prompt.
- The GUI lists the file's `primary` entries at the top of the File menu, with `a>b` names as
  submenus, and picking one connects at once. The Connect dialog suggests them too, and shows where
  a typed name leads.
- **An entry's own `L:` prefix decides TLS.** A plaintext entry connects without `-insecure`, and
  the Connect dialog's TLS box shows the entry's choice while its name is in the host field.
- `-noother on` (GUI, saved), once anything is listed, hides File → Connect… and turns the Connect
  dialog's host field into a drop-down of the listed hosts.

### Other changes

- File → Recent records a host-list name as you typed it, with the TLS that connect used, and
  looks it up again on every use, so a recent follows its entry when the file changes.
- A TLS failure on an `L:` entry says `Remove L: from NAME in ibm_hosts` instead of telling you to
  untick TLS, which an entry ignores.
- Problems in the file (short lines, an empty part of an `a>b` name, a repeated name, a name like
  `lu@mvs` that cannot be looked up) are reported in one line at launch. A name that cannot be
  looked up is not listed in the File menu or the Connect dialog. An entry's login actions are kept but not run yet, and the first connect
  to one says so.
