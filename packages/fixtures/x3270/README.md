# x3270 reference captures

**Licence.** `sscp-lu-data.trc` and the four `devname_*.trc` files are x3270's own test traces,
copied verbatim from suite3270-4.5 and redistributed under x3270's BSD-3-Clause licence, whose
notice is reproduced in full in [`LICENSE-x3270.md`](LICENSE-x3270.md) as that licence requires.
The other files here were captured by this project and are covered by the repository's MIT licence.

**Status: three ordinary reference captures, plus five files that are `playback -b`
fixtures rather than `conformance.test.ts` ones (a different kind, see below).**

- `vm370-conformance-model2.trace` — a real s3270 capture against VM/370.
  `conformance.test.ts` picks up `*.trace` files here automatically and runs
  against this one, so the test is live rather than skipped.
- `tso-query-reply.txt` — **not** a conformance capture. It is the Read Partition
  (Query) / Query Reply exchange that s3270 performs with MVS 3.8j TK5's TSO. Query
  Reply landed in stage 2a, and a live GUI session has since logged on to TSO at 43
  rows — which TSO only reaches after this Query is answered — so this is kept as
  the byte-level reference for what a real, accepted answer looks like on this host,
  not as a description of a gap. The `.txt` extension is deliberate: it keeps this
  file out of the `*.trace` glob, because it is an excerpt of two records rather than
  a whole session and would be meaningless as a replay fixture.
- `sscp-lu-data.trc` — **not** a `conformance.test.ts` fixture either, and not
  captured against our own Hercules host: it is x3270's OWN shipped test trace
  (`s3270/Test/sscp-lu-data.trc` in the suite3270-4.5 source tree), copied here
  verbatim so `packages/cli/scripts/drive-playback.py` can replay it without
  requiring a hand-built suite3270 checkout for the trace itself (the `playback`
  binary that plays it back still has to come from such a checkout — see that
  script's `FIXTURES` comment). Recorded by x3270 v4.3pre1
  (`Command: x3270 -trace -geometry +64+19`) against x3270's own public local test
  target, `Common/Test/target/target.py`, listening on `localhost:8021` — confirmed
  by the "x3270 test target" banner text inside the trace itself. This is x3270's
  open-source test infrastructure, not a private or sensitive live host, and the
  file carries no typed credentials (grepped for `password`/`passwd`; the session
  never logs on to anything, it only reaches the test target's own service menu).
  Kept because it is the one trace among drive-playback.py's traces whose host
  grants BIND-IMAGE and sends a real BIND, giving BIND/UNBIND parsing a real-host
  witness that no other available trace provides (both Hercules test hosts refuse
  TN3270E option 40 outright, and public z/VM 4.4 withdraws it before negotiation
  completes). It also exercises a code path none of the four devname traces below
  do: a host NARROWING the requested FUNCTIONS set rather than granting all of it.
- `devname_success.trc`, `devname_failure.trc`, `devname_change1.trc`,
  `devname_change2.trc` — the SAME kind of copy as `sscp-lu-data.trc` above (x3270's
  own shipped test traces, `s3270/Test/devname_*.trc`, copied verbatim so
  `drive-playback.py` can replay them with no suite3270 checkout needed for the
  trace itself), against the SAME public local test target
  (`Common/Test/target/target.py`, `localhost:8021`, confirmed by the same "x3270
  test target" banner text; no typed credentials — grepped for
  `password`/`passwd`). Recorded by s3270 v4.4pre1 (`Command:` lines inside each
  file). These are Task 8's payoff traces: the ones that motivated adding
  NEW-ENVIRON (telnet option 39) in the first place, each exercising `-devname`'s
  iterating DEVNAME uservar (`foo001`, `foo002`, ... for `devname_success.trc`'s
  `foo===` template; single-digit `foo1`, `foo2`, ... saturating at `foo9` for
  `devname_failure.trc`/`devname_change1.trc`'s `foo=`; `bar1`, `bar2`, ... for
  `devname_change2.trc`, which sets its template via an in-session `Set("devname",
  "bar=")` macro rather than a `-devname` flag — see the `Case` block comment in
  drive-playback.py for why a start-time flag reproduces that state for a harness
  with no scripted `Set()` step). Originally excluded (2026-09-18, before
  NEW-ENVIRON existed) with the measured one-block WONT-NEW-ENVIRON mismatch; now
  driven directly, matching 9 blocks each with no mismatch — see each trace's `Case`
  in drive-playback.py for the exact bytes and why the harness's short scripted Quit
  stops all four in the same place.

## What belongs here

Each `*.trace` file is a trace of a real x3270/s3270 session, driving the **same
Hercules host** that our own fixtures in `packages/fixtures/traces/` were
recorded against, produced with the **same scripted command list** (a
`packages/cli/scripts/*.txt`-style file, or the s3270 equivalent) that
produced our fixture. The comparison in `conformance.test.ts` is only
meaningful if both clients did the same thing — a hand-driven x3270 session
typed differently from our own recording proves nothing.

`sscp-lu-data.trc` and the four `devname_*.trc` files above are exempt from this
rule the same way `tso-query-reply.txt` is: none of the five is compared against
one of our own recordings by `conformance.test.ts`, all five are replayed at our
live client by `drive-playback.py`/`playback -b`, so "same host, same script as our
fixture" does not apply — there is no "our fixture" on the other side of any of
them. Their `.trc` extension (matching the extension x3270's own suite uses for
these files) keeps them out of the `*.trace` glob for the same reason
`tso-query-reply.txt` uses `.txt`, just via a different extension because these
files are themselves a foreign trace format, not an excerpt of one of ours.

Every `.trace` file added here must ship together with:

1. The exact command script used to produce it (checked in alongside the
   trace, e.g. as a sibling file or a reference to the
   `packages/cli/scripts/*.txt` file it reused).
2. A one-line note (in this README or a per-file comment) of which host and
   OS build it was captured against, and on what date.

Example capture command, from the stage-1 plan (Task 17, Step 1):

```bash
# On the user's Mac, against the same Hercules host our own fixtures use:
# record-mvs.txt holds a String("TK5PASSWORD") placeholder; fill it from the environment:
sed "/^String/s/TK5PASSWORD/$TN3270_PASSWORD/" packages/cli/scripts/record-mvs.txt \
  | s3270 -trace -tracefile /tmp/x3270-ref.trace HOST:PORT
```

## Passwords must be redacted

These traces contain the same typed credentials as our own live-host
fixtures (see `docs/live-testing.md`) and are subject to the same rule:
**never commit a working password.** Before adding a capture here, find and
redact any record carrying a typed password the same way
`docs/live-testing.md` describes for `packages/fixtures/traces/` — replace
the specific sent record with a comment noting the redaction, not the whole
file, and note here that the fixture is therefore replay-only up to the
logon point.

## What a divergence means

When `conformance.test.ts` finds our outbound bytes differ from what x3270
sent for the same inbound trace, the difference is exactly one of three
things, and figuring out which one matters:

1. **Our bug.** Fix the code, and add a unit test in `packages/core/test/`
   that reproduces the specific record in isolation (not just relying on the
   conformance test to keep catching it).
2. **A legitimate, deliberate difference** — for example, x3270 supporting an
   extended attribute or order this stage 1 client intentionally defers.
   Document it in the design spec's deliberate-differences list
   (`docs/superpowers/specs/2026-08-15-tn3270-client-design.md`) rather than
   changing code to hide it.
3. **A capture artifact** — the two sessions didn't actually do the same
   thing (different timing, a typo during a supposedly-scripted run, a stale
   command script that no longer matches what's checked in). Fix the capture
   procedure and re-record; do not touch the client code for this case.

**Do not "fix" a divergence by loosening the comparison** — widening the
negotiation exclusion, dropping a record from the comparison, or relaxing
`toEqual` to something fuzzier defeats the entire point of this harness, which
is to catch exactly this class of difference against a real reference
implementation.

## File format

Drop captures in **either** format; the harness sniffs and converts.

- **x3270 native** (`s3270 -trace -tracefile`): `< 0x0   f5c311...` — direction
  char, byte offset in hex, unspaced hex bytes, 32 per line. Note x3270's `<`
  means data x3270 **sent**; ours means received. `trace_netdata()` in
  `Common/telnet.c:3325` is the authority.
- **Ours** (`Trace.toText()` / the CLI's `Trace(on)`): `0.000 < f5 c3` — elapsed
  seconds, direction, spaced hex, 16 per line, `+` marking a continuation of one
  chunk.

`parseX3270Trace()` and `x3270TraceToOurs()` in `packages/core/src/x3270trace.ts`
handle the conversion. x3270's netdata lines carry byte offsets rather than
timestamps, so converted traces show `0.000` throughout — that is honest about
what the source file contains, not a bug.
