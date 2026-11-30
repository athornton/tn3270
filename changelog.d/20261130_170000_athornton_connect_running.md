### New features

- The GUI's **File** menu gains **Connect…**, **Recent** and **Disconnect**. Connect… opens the
  Connect dialog over a running, disconnected window (its button is Cancel, and closing it never
  quits). Recent lists the last 5 hosts that connected and connects at once; the dialog's Host
  field suggests them too. They are kept in `recent-hosts.json` in the app's userData directory.
- **Disconnect cancels a connect attempt in flight**, in the GUI and through core's
  `Session.disconnect()` for every front end (`ConnectCancelledError`, worded `connection attempt
  cancelled`); frontend's `tcpConnect` takes an optional `AbortSignal`.

### Changes

- Disconnect moved from the GUI's Model menu to File, so a `--terminal-type` session has one too.
