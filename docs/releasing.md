# Releasing

**Tag-triggered, as of 2026-11-09** (`docs/superpowers/specs/2026-11-09-npm-trusted-publishing-design.md`,
`docs/superpowers/plans/2026-11-09-npm-trusted-publishing.md`). Pushing a `vX.Y.Z` tag runs
`.github/workflows/package.yml`'s six matrix jobs on the tagged commit, then `release-check`
(fails a bad tag or a mismatched tarball set before anyone is asked to approve anything) and
`publish` (waits for one approval in the GitHub environment `npm`, then publishes over OIDC — no
npm token anywhere — and reads the registry back to prove every package actually landed), then
`github-release` (creates the GitHub release `vX.Y.Z` with the run's native installers, a
`SHA256SUMS` and notes built from `CHANGELOG.md`; see *The GitHub release* below). The
*Fallback* section below, run by hand, is what this replaces. Since the one-time setup's last
step (2026-12-28) no token can publish; the fallback is now a logged-in publish with a
two-factor code.

**npm publishing is proven end to end by release 0.1.3** (*Release history*). **The GitHub
release is proven by release 0.1.4**, the first tag run with the `github-release` job
(`docs/superpowers/specs/2026-11-09-github-release-and-changelog-design.md`), and 0.2.0 ran the
whole chain green first time, with the first signed macOS app.

## One-time setup (done, 2026-11-09)

1. The GitHub environment `npm` (created with `gh api`): required reviewer `athornton`,
   self-review allowed (the same person pushes the tag and approves), deployments limited to
   tags matching `v*.*.*`.
2. On npmjs.com, each of the eight `@tn3270/*` packages' Settings → Trusted publishing → GitHub
   Actions: owner `athornton`, repository `tn3270`, workflow `package.yml`, environment `npm`.
   Done by the user, 2026-11-09: npm publish ON, dist-tag OFF, stage publish ON.
3. On each package, Publishing access → "Require two-factor authentication and disallow tokens"
   (what `npm access set mfa=publish` sets). **Done by the user on all eight, 2026-12-28.**
   Trusted publishers keep working; a token-based `npm publish` is now refused, so the *Fallback*
   below needs a logged-in account and its two-factor code. The setting is not public: check it
   on each package's Settings page on npmjs.com.

Renaming `.github/workflows/package.yml` or the `npm` GitHub environment breaks every one of the
eight trusted-publisher entries above — they name this file and that environment literally, not
"the packaging workflow" — with no warning until the next tag push fails.

## The changelog: a fragment with each change

`CHANGELOG.md` says what changed for users in each release; its entries are written by
[scriv](https://scriv.readthedocs.io/) (configuration `changelog.d/scriv.ini`, fragment template
`changelog.d/_template.md.jinja`), and the GitHub release's notes quote the version's entry.

- **With each functional change**, in the same commit: `uvx scriv create` writes a new fragment in
  `changelog.d/` from the template. Fill in the categories that apply (*Backwards-incompatible
  changes*, *New features*, *Bug fixes*, *Other changes*) with `- ` items in plain language for
  the user, delete the rest, and commit the fragment with the change. A change nobody using the
  packages or the installers would notice needs no fragment.
- **At release** (*Procedure*, step 1): `uvx scriv collect --version X.Y.Z` gathers every fragment
  into a new `## X.Y.Z (date)` entry at the top of `CHANGELOG.md`, keeping only the filled-in
  categories, and deletes the fragments. Read the entry, edit it if it needs it, commit it with the
  version bump.

`uvx` is uv's (`~/.local/bin/uvx` here); CI installs `scriv==1.8.1` with `pipx`. Where only a system
`uv` exists (the RSP lab after a user-environment reset, which moves `~/.local` aside), `uv tool run
scriv` is the same command: `uvx` is its shorthand.

## Procedure

1. **Bump the version.** All nine workspaces (eight published `@tn3270/*` packages plus the
   private root) move in lockstep — `scripts/set-version.mjs` rewrites every manifest's own
   `"version"`, every `@tn3270/*` dependency range, and `packages/core/src/index.ts`'s `VERSION`
   literal, computing every file's new contents before writing any of them so a malformed
   manifest cannot leave the tree half-bumped.

   ```sh
   npm run version:set -- X.Y.Z
   npm install        # updates package-lock.json to match
   uvx scriv collect --version X.Y.Z    # the changelog fragments become CHANGELOG.md's X.Y.Z entry
   ```

   `release-check` refuses a tag whose version has no `CHANGELOG.md` entry (or an entry with no
   `- ` item), and one with fragments left in `changelog.d/`, so skipping `collect` stops the
   release before the approval rather than after.

2. **Commit and push.**

   ```sh
   git add -A
   git commit -m "release: X.Y.Z"
   git push
   ```

3. **Wait for CI to go green** on that commit's `package` workflow run (all six matrix jobs).

4. **Tag it and push the tag.**

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

   The tag push re-triggers `package.yml`: the six matrix jobs run again on the tagged commit
   (so the tarballs `release-check` and `publish` use come from a run that tested that exact
   commit under the tag), then `release-check`, then `publish`, then `github-release`.

   `release-check` refuses, before anyone is asked to approve: a tag that is not the manifests'
   version, or a tarball set that is not the eight packages at it (`publish.mjs --check`); a
   `gui-*` artifact set that is not exactly the seven installers of that version
   (`release-notes.mjs --check-installers`); and a changelog not ready for it (`release-notes.mjs
   --check-changelog`, above). All three are checked there because `npm publish` cannot be undone
   and `github-release` only runs after it.

5. **Approve.** In the Actions tab, the `publish` job run is waiting on the `npm` environment's
   required reviewer. Review it, approve it.

6. **Read the summary line.** `publish.mjs --publish`'s last line of output is
   `published X.Y.Z: N new, M already there, registry verified` — printed only once every
   tarball's `dist.shasum` has actually been read back from the registry. That line, not the exit
   code and not "npm publish didn't print an error", is the proof the 0.1.1 near-miss (below)
   shows was missing the first time: a release is not done until this line says so.

7. **Check the GitHub release.** `github-release` needs no second approval (the one on `publish`
   covers it). Its last line, `release-notes: vX.Y.Z holds exactly the 8 files of installers, each
   at its size and (where GitHub gives one) digest`, is printed only after the release has been
   read back. Look at the release page once: the notes, the seven installers and `SHA256SUMS`.

## The GitHub release

The `github-release` job (`needs: publish`, so a release never exists without its npm packages;
`contents: write`, its only write permission; no environment of its own) runs
`scripts/release-notes.mjs`, which holds every rule and is unit-tested
(`packages/core/test/releaseNotes.test.ts`):

- **Assets**: the run's `gui-*` artifacts, downloaded together — `TN3270-X.Y.Z-mac-universal.dmg`
  and `.zip`, `-linux-x86_64.AppImage`, `-linux-amd64.deb`, `-linux-arm64.AppImage`,
  `-linux-arm64.deb`, `-win-x64.exe` — exactly those seven, and `SHA256SUMS` over them
  (`sha256sum -c SHA256SUMS` compatible), written by `--compose`.
- **Notes** (`--compose`, written to `release-notes.md`): a fixed header (the `npm install -g`
  lines at X.Y.Z, which installer is for which system, a signing note, how to verify
  `SHA256SUMS` and the npm provenance). The signing note, "**Signing.**", says the macOS app has
  a Developer ID signature and is notarized and stapled (the dmg itself unsigned, by design), the
  Windows installer is **not** signed (SmartScreen: *More info* → *Run anyway*), and the Linux
  AppImage and `.deb` are not signed; the mac *Open Anyway* workaround is gone, and
  `packages/core/test/releaseNotes.test.ts` requires that wording and no mention of Azure. `## What
  changed`, the version's `CHANGELOG.md` entry
  verbatim (`scriv print --version X.Y.Z`); `## Commits`, `git log --first-parent` since the
  previous release tag (the highest lower `vA.B.C` tag that is an ancestor), each subject
  markdown-escaped; `## Pull requests`, GitHub's generated list, only when it lists any (this
  repository merges by push, so usually not); and one compare link.
- **Create or update**: `gh release create vX.Y.Z --verify-tag` the first time; on a re-run,
  where the release already exists, `gh release edit` (the notes) and `gh release upload
  --clobber` (the assets).
- **Read back** (`--verify-release`): the release's assets must be exactly the local files, each
  uploaded, at the local size and, where GitHub reports a `digest`, the local sha256.

Every push also runs `release-notes.mjs --dry-run artifacts/gui` in the `ubuntu-latest` job,
after packaging: the same composition for that runner's own installers, no tag and no network,
with changelog problems (no entry for the current version, uncollected fragments) printed as
warnings — normal between releases.

## If the `publish` job fails

Diagnose from the log (`gh run view <id> --log`, or the Actions UI). `publish.mjs --publish` is
safe to re-run: a version already on the registry with identical bytes is skipped, not
re-published, and the first real failure names which packages were never attempted.

**The right recovery is "Re-run failed jobs", never "Re-run all jobs".** "Re-run all jobs" reruns
`package` too, which repacks the tarballs from scratch (`npm run pack:npm`) — and a freshly
packed tarball need not be byte-identical to the one `release-check` and `publish` already
validated (see below), so re-running everything can hand `publish` a *different* tarball than the
one the tag's original CI run tested, defeating the entire point of this design: that the
published bytes are exactly the ones CI built and tested. "Re-run failed jobs" keeps the original
run's `npm-tarballs` artifact and re-runs only the failed job (and anything after it) against it;
the re-run `publish` waits for approval again.

**A defect in the workflow file itself cannot be fixed by re-running:** a re-run replays the YAML
at the tagged commit. Fix it on `main` and release a new patch version, or publish the original
run's artifact by hand (*Fallback* below).

**If `github-release` fails** (npm publishing has already succeeded): "Re-run failed jobs" again.
It re-runs only that job, with no second approval (`publish` holds the environment). The job is
safe to repeat — it finds the release it may have half-made, even one left a DRAFT by a create
killed mid-upload, re-uploads every asset with `--clobber`, then rewrites the notes with
`--draft=false` — and it uses the run's original `gui-*` artifacts, the installers that run
tested. Its read-back names an asset on the release that this run did not make
(`gh release delete-asset vX.Y.Z NAME` removes it).

**If the `github-release` job itself is broken** (its YAML or `scripts/release-notes.mjs` at the
tagged commit), a re-run cannot help, and npm already holds X.Y.Z. Cut the release by hand from
the run's own artifacts, in a checkout of the tag:

```sh
gh run download RUN_ID -R athornton/tn3270 -p 'gui-*' -D installers   # then flatten installers/*/* into installers/
GITHUB_REF_NAME=vX.Y.Z GITHUB_REF_TYPE=tag GITHUB_REPOSITORY=athornton/tn3270 \
  node scripts/release-notes.mjs --compose installers        # needs scriv 1.8.1 on PATH, and gh logged in
gh release create vX.Y.Z --verify-tag --title vX.Y.Z --notes-file release-notes.md installers/*
GITHUB_REF_NAME=vX.Y.Z GITHUB_REF_TYPE=tag GITHUB_REPOSITORY=athornton/tn3270 \
  node scripts/release-notes.mjs --verify-release installers
```

## Why a tarball packed on a dev box can't match CI's byte-for-byte

`npm pack` writes each file's mode bits, read from the filesystem, into the tarball. A developer's
shell commonly has a umask that leaves ordinary files at `0640` (owner read/write, group read, no
world access); GitHub-hosted runners run with umask `022`, giving `0644`. Same file contents,
different tar header bytes, different sha1 for the whole `.tgz` — and the sha1 of the whole file
is exactly what `registryShasum`/`verifyReadBack` compare against the registry's `dist.shasum`.

So a tarball packed locally is not a substitute for CI's artifact, even from an identical commit,
even with identical source: `release-check`/`publish` would see it as a *different* release (not
missing, not identical — `decide()`'s `'conflict'`) if the registry already holds CI's bytes, or
it would simply be unverifiable against what CI tested. **Whenever a manual publish is standing in
for the automated path — recovering from a problem, or before the one-time setup above is
finished — the tarballs must be the tag's own green CI run's `npm-tarballs` artifact**, downloaded
and published as-is, never packed fresh on whatever machine is doing the publishing.

## Fallback: publish by hand

Since 2026-12-28 every package requires two-factor authentication and refuses tokens (One-time
setup, step 3), so this works only from a logged-in `npm` session, with your two-factor code at
each `npm publish`. No access token, automation or granular, can publish.

### Prerequisites

- An npm account with publish rights on the `@tn3270` org (the user owns it) and 2FA enabled —
  `npm publish` of a new package under a scoped org asks for a one-time code.
- `npm whoami` succeeds, and `npm access ls-packages @tn3270` (once anything has been published)
  shows you with write access.
- A clean working tree on the branch you are releasing from, with CI green on it.

### 1. Get the tarballs

**From the tag's own green CI run's `npm-tarballs` artifact** (`.github/workflows/package.yml`
uploads it from the `ubuntu-latest` job only, so the tarballs are not duplicated across runners) —
see *Why a tarball packed on a dev box can't match CI's byte-for-byte* above for why this is not
optional once a release has a tag. (Before the first tag/CI run for a version exists at all —
e.g. testing this procedure itself — build locally instead: `npm run build && npm run bundle:gui
&& npm run pack:npm`, writing `artifacts/npm/*.tgz`.)

`pack:npm` (`scripts/pack.mjs`) refuses before packing anything if `packages/gui/app/BUNDLED` is
missing, if any `dist/` holds a compiled file whose source is gone, or if any published package's
`dist/` is older than its own `src/` — so a tarball that exists is a tarball built from the source
it claims to be.

It also refuses, after packing, any tarball without `package/LICENSE`. npm packs a LICENSE only
from the package's own directory, so each `packages/*/LICENSE` is a tracked copy of the root one
(`packages/core/test/manifests.test.ts` fails if a copy differs). Edit the root `LICENSE` and
copy it into every package in the same commit.

Check the names actually produced:

```sh
ls artifacts/npm
```

The naming is `npm pack`'s own: `@tn3270/<name>@<version>` becomes
`tn3270-<name>-<version>.tgz` (the `@` dropped, the `/` replaced with `-`).

### 2. Publish, in dependency order

First a dry run of each, which publishes nothing and lists what would go up — check that
`LICENSE` is in every list:

```sh
for t in core frontend node-files canvas cli tui web gui; do
  npm publish --dry-run artifacts/npm/tn3270-$t-X.Y.Z.tgz
done
```

Then for real. The four library packages have no stable API and exist only because the front
ends depend on them, but npm still needs their tarball published before anything that names them
as a dependency. Each package's own `dependencies` (checked in every `packages/*/package.json`)
gives the order: `frontend` depends on `core`; `node-files` depends on `frontend`; `canvas`
depends on `core` and `frontend`; every front end (`cli`, `tui`, `web`, `gui`) depends on some
combination of all four. Publishing `core`, `frontend`, `node-files`, `canvas` in that order
satisfies every one of those edges before any front end needs it.

**A first 0.1.1 attempt published nothing, quietly.** The publishing machine was not logged in
(`npm whoami`: E401), so every `npm publish` in the loop failed, and an `npm unpublish` there
appeared to succeed while the registry did not change; it was noticed only because the registry
was checked afterwards. So: run `npm whoami` before the loop, end each loop body with `|| break`
so the first failure stops it, and check the registry (not the client's output) afterwards:

```sh
npm whoami        # must print the publishing account
for t in core frontend node-files canvas cli tui web gui; do npm publish artifacts/npm/tn3270-$t-X.Y.Z.tgz || break; done
```

Every manifest already sets `publishConfig.access: public` (checked by
`packages/core/test/manifests.test.ts`), so `npm publish` needs no `--access` flag even though
these are scoped packages.

### 3. Verify, on a clean machine

```sh
npm install -g @tn3270/tui
tn3270 --bogus     # exits 2, prints a usage error naming "unrecognized argument"
npm install -g @tn3270/gui
tn3270-gui ...     # first run prints "Downloading Electron binary..." and fetches it
```

That is the same shape `scripts/install-smoke.mjs` already checks against the unpublished
tarballs in CI — this step is the same check against the real registry.

## Native artifacts

electron-builder's output (macOS universal `.dmg`/`.zip`, Linux x64 and arm64 AppImage/`.deb`,
a Windows x64 NSIS installer) is uploaded by each packaging run as `gui-<os>` artifacts (one per
uploading runner: `ubuntu-latest`, `ubuntu-24.04-arm`, `macos-latest`, `windows-latest` —
`macos-26-intel` builds the same universal mac app and does not re-upload it). A tag run attaches
them to the GitHub release `vX.Y.Z` (*The GitHub release* above). On a tag run the mac app is
signed (*Code signing* below). The Windows installer is not signed in CI (a Microsoft Store MSIX
route is planned; *Store probe* below), and the Linux ones never are. There is no auto-update.

## Code signing (release installers)

**macOS: built 2026-11-10 on branch `signing` and PROVEN by signed CI run 42959265358**
(2026-11-11: signed, notarized, stapled, verified by `verify-signatures.mjs`, and launched).
**Windows: not signed in CI** (spec amendment 2026-11-11, below). Spec
`docs/superpowers/specs/2026-11-10-code-signing-design.md`, plan
`docs/superpowers/plans/2026-11-10-code-signing.md`. One matrix job carries `sign: true`:
`macos-latest` (the universal app). It signs only on a `v*` tag push, or on a `workflow_dispatch`
with the `sign` input ticked. That run puts the job in the GitHub environment `signing`, and every
other run uses no environment. Every other job, and every other run of that one, builds exactly as
before: unsigned.

**Windows.** The plan was Azure Artifact Signing; there is no Azure subscription, and it was
dropped (*Abandoned: Azure Artifact Signing*, below). Windows is planned to ship signed through
the **Microsoft Store as an MSIX**, which Microsoft signs: a later, separately designed project.
Until then the NSIS `.exe` on the GitHub release is unsigned, and stays a release artifact for
people who prefer it. `windows-latest` carries `verify: unsigned` instead of `sign`, so it checks
on **every** run, tags included, that its installer is unsigned: a half-configured signing setup
that signed it anyway fails the run instead of going unnoticed.

- **What decides it.** The package:gui step sets `TN3270_SIGN=1` (macos-latest only) and
  `packages/gui/signing.cjs` turns on signing mode. Before electron-builder starts, it throws an
  error naming every missing credential: `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY`,
  `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` (with `APPLE_API_KEY` an existing file). It also sets
  `forceCodeSigning`, so an identity that cannot be found fails the build. Without it,
  electron-builder skips signing and notarization with no error. (`signing.cjs` still has its
  unit-tested win32 branch, which requires the four `AZURE_SIGNING_*` variables; nothing in CI
  sets `TN3270_SIGN=1` on Windows, so it never runs.)
- **What gets signed.** The `.app` is signed with the Developer ID Application certificate
  (hardened runtime), notarized and stapled before the `.dmg` and `.zip` are built from it. **The
  `.dmg` itself is not signed**, by design: electron-builder's default, which its schema says
  avoids notarization errors. Nothing on Windows is signed.
- **What checks it.** `scripts/verify-signatures.mjs` runs after packaging on both jobs, on
  **every** run. On macOS the ref and the input pick the mode, not `matrix.sign`, so a broken
  signing expression fails a tag run instead of shipping unsigned installers: `--expect signed`
  on a tag or a signing dispatch, and `--expect unsigned` everywhere else. It checks the
  `TN3270.app` in both the `.zip` and the `.dmg`: `codesign --verify --deep --strict`, a
  `Developer ID Application: … (APPLE_TEAM_ID)` leaf with that `TeamIdentifier` and the runtime
  flag, `spctl` saying `source=Notarized Developer ID`, and `xcrun stapler validate`. On Windows
  the mode is fixed, `matrix.verify` (`unsigned`), in a separate step: it checks the installer,
  then silent-installs it as package-smoke does and checks the installed `TN3270.exe` and
  `Uninstall TN3270.exe`, then uninstalls; each must be `NotSigned`. (The verifier's Windows
  `signed` mode, a `Valid` signer whose `CN=` equals `AZURE_SIGNING_PUBLISHER`, is kept and
  unit-tested but unused.) Each artifact prints one line, `ok <artifact>: signed` or
  `ok <artifact>: unsigned`. `VERIFY_SIGNATURES_ECHO=1` puts the raw tool output in the log.

**Measured by the signed mac run (42959265358):** the exact signed wording of `codesign -dv`,
`codesign --verify`, `spctl` and `xcrun stapler validate`; its captures replaced the provisional
mac fixtures (commit 07a64aa). **Also measured:** `environment: ''` means no environment: after
the unsigned run 42947618085 the `signing` environment had zero deployments. And a signing run
with the `APPLE_API_ISSUER` variable deleted (run 43060308089) failed at
`package:gui` with `TN3270_SIGN=1 but APPLE_API_ISSUER is not set`, before anything was signed or
sent to Apple.

### One-time setup: Apple

You need the Account Holder role for the certificate and an Admin account in App Store Connect for
the API key. Steps 1-3 use `openssl` on the command line, NOT Keychain Access: Keychain Access is
gone in macOS 27 (its replacement, Passwords, is not documented here as making CSRs or exporting
`.p12`s), and the command line works on any macOS or Linux. Work in a private directory and delete
it at the end (step 3); `tn3270-devid.key` is the signing key itself.

1. **Private key and certificate signing request.** Apple requires a 2048-bit RSA key.

   ```
   mkdir -m 700 ~/devid && cd ~/devid
   openssl genrsa -out tn3270-devid.key 2048
   openssl req -new -key tn3270-devid.key -out tn3270-devid.csr \
     -subj "/emailAddress=you@example.com/CN=tn3270 Developer ID/C=US"
   ```

   The CSR's subject only identifies the request; Apple writes its own subject into the
   certificate.
2. **Developer ID Application certificate.** Go to developer.apple.com → Account →
   **Certificates, Identifiers & Profiles** → **Certificates** → **+**. Under **Software**, select
   **Developer ID** → **Continue** → **Developer ID Application** → **Continue**. If you are asked
   for a *Developer ID Certificate Intermediary*, choose **G2 Sub-CA (Xcode 11.4.1 or later)**.
   **Choose File** (`tn3270-devid.csr`) → **Continue** → **Download** (a DER `.cer`, typically
   `developerID_application.cer`; move it into `~/devid`). A team can hold up to five at a time.
   Check it, and fetch Apple's G2 intermediate so the `.p12` carries the whole chain:

   ```
   openssl x509 -inform DER -in developerID_application.cer -out tn3270-devid.pem
   openssl x509 -in tn3270-devid.pem -noout -subject -enddate
   curl -fsSLO https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer
   openssl x509 -inform DER -in DeveloperIDG2CA.cer -out DeveloperIDG2CA.pem
   ```

   The subject's CN must read `Developer ID Application: <Name> (<TEAMID>)`. **Validity:** Apple's
   *Replace Developer ID certificates* page says "Certificates issued from G2 are valid for one year
   and must be renewed annually" (checked 2026-11-10). Record the `notAfter` date printed above
   under *Rotation* below. The intermediate, measured 2026-11-11: subject
   `CN=Developer ID Certification Authority, OU=G2`, issuer Apple Root CA, notAfter 2031-09-17,
   SHA-256 `F1:6C:D3:C5:4C:7F:83:CE:A4:BF:1A:3E:6A:08:19:C8:AA:A8:E4:A1:52:8F:D1:44:71:5F:35:06:43:D2:DF:3A`.
3. **Make the `.p12`.** It must hold the key, the certificate and the intermediate, and it must
   use the legacy SHA1/3DES encryption, because macOS `security import` (which electron-builder
   uses to load `CSC_LINK` into its temporary keychain) has historically refused OpenSSL 3's
   default AES/PBKDF2 `.p12`s. Find out which `openssl` you have with `openssl version`:
   - **LibreSSL** (macOS's own `/usr/bin/openssl`), which defaults to the legacy algorithms:

     ```
     openssl pkcs12 -export -inkey tn3270-devid.key -in tn3270-devid.pem \
       -certfile DeveloperIDG2CA.pem -name "tn3270 Developer ID" -out tn3270-devid.p12
     ```

   - **OpenSSL 3** (Homebrew, Linux): the same command with `-legacy` added after `-export`.

   It prompts for an export password: that is `MAC_CERT_PASSWORD`, and the base64 of the file is
   `MAC_CERT_P12_BASE64` (commands under *GitHub* below). Check the bundle before uploading it:
   `openssl pkcs12 -in tn3270-devid.p12 -info -noout` (add `-legacy` on OpenSSL 3) must ask for
   the password and report a shrouded key bag and two certificates. Once both secrets are set,
   keep `tn3270-devid.key` and `tn3270-devid.p12` somewhere offline if you want to re-use them
   for the year, and `rm -rf ~/devid`. A lost key only means making a new certificate.
4. **Team ID.** This is the ten characters in parentheses in the certificate's name:
   `APPLE_TEAM_ID`. The verifier requires the leaf authority to end in `(<TEAMID>)` and
   `TeamIdentifier` to equal it.
5. **App Store Connect API key, for notarization.** Go to appstoreconnect.apple.com → **Users and
   Access** → **Integrations** tab → **App Store Connect API** (left column) → **Team Keys** →
   **Generate API Key** (or **+** if a key already exists). Name it `tn3270-notarize`, set
   **Access** to **Developer**, and click **Generate**. Click **Download API Key** to get
   `AuthKey_<KEYID>.p8`. **It can be downloaded once only.** Apple keeps no copy, so a lost key
   means revoking it and generating another. The file's contents are `APPLE_API_KEY_P8`, the
   key's **Key ID** is `APPLE_API_KEY_ID`, and the **Issuer ID** shown on the same Team Keys page
   is `APPLE_API_ISSUER`. *Not confirmed:* Apple's pages say only that "the key ID and other
   information appear on the page" without placing the Issuer ID, and none of the pages read here
   names the minimum role notarization needs. *Developer* is the plan's choice. If notarization is
   refused for permissions, that is the first thing to check.

### One-time setup: GitHub

**The environment** `signing` has **no required reviewer**: a signing run must not wait for
anyone. Its deployment refs are limited to tags `v*.*.*` and branch `main`, plus a **temporary**
`signing` branch rule while this branch is being proven, removed at merge (plan Task 10):

```sh
/usr/bin/gh api -X PUT repos/athornton/tn3270/environments/signing \
  -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
/usr/bin/gh api -X POST repos/athornton/tn3270/environments/signing/deployment-branch-policies -f name='v*.*.*' -f type=tag
/usr/bin/gh api -X POST repos/athornton/tn3270/environments/signing/deployment-branch-policies -f name=main -f type=branch
/usr/bin/gh api -X POST repos/athornton/tn3270/environments/signing/deployment-branch-policies -f name=signing -f type=branch   # TEMPORARY
```

**The secrets.** Set them on the Mac that holds the files. `gh secret set` reads the value from
stdin when there is no `--body`, so no value appears in shell history or in the process list:

```sh
base64 -i tn3270-devid.p12 | /usr/bin/gh secret set MAC_CERT_P12_BASE64 --env signing
/usr/bin/gh secret set MAC_CERT_PASSWORD --env signing          # prompts for the .p12 password
/usr/bin/gh secret set APPLE_API_KEY_P8 --env signing < AuthKey_XXXXXXXXXX.p8
```

**The variables.** None of these are secret: the team ID is in every signature, and the key ID
and issuer grant nothing without the `.p8`.

```sh
/usr/bin/gh variable set APPLE_TEAM_ID    --env signing --body XXXXXXXXXX
/usr/bin/gh variable set APPLE_API_KEY_ID --env signing --body XXXXXXXXXX
/usr/bin/gh variable set APPLE_API_ISSUER --env signing --body xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

Check the names (never the values): `/usr/bin/gh secret list --env signing` must list exactly the
3 secrets, and `/usr/bin/gh variable list --env signing` exactly the 3 variables (no `AZURE_*`:
the workflow reads none).

| Name | Kind | What it is | Read by (in `.github/workflows/package.yml` unless noted) |
| --- | --- | --- | --- |
| `MAC_CERT_P12_BASE64` | **secret** | base64 of the exported Developer ID Application `.p12` (certificate and private key) | package:gui step, as `CSC_LINK`. electron-builder decodes it into a temporary keychain. `signing.cjs` requires it. |
| `MAC_CERT_PASSWORD` | **secret** | the `.p12` export password | package:gui step, as `CSC_KEY_PASSWORD`. `signing.cjs` requires it. |
| `APPLE_API_KEY_P8` | **secret** | contents of `AuthKey_<KEYID>.p8` | step *notarization key (.p8) into RUNNER_TEMP*, which writes `$RUNNER_TEMP/AuthKey.p8` and exports its **path** as `APPLE_API_KEY`. `signing.cjs` requires that path to exist. Notarization uses it. |
| `APPLE_TEAM_ID` | variable | the ten-character team ID | *verify signatures* step only: the leaf's `(<TEAMID>)` and `TeamIdentifier` must match |
| `APPLE_API_KEY_ID` | variable | the API key's Key ID | package:gui step. `signing.cjs` requires it. Notarization uses it. |
| `APPLE_API_ISSUER` | variable | the Team Keys page's Issuer ID | package:gui step. `signing.cjs` requires it. Notarization uses it. |

### A signing proof, without a release

```sh
/usr/bin/gh workflow run package.yml --ref <branch> -f sign=true
/usr/bin/gh run list --workflow package.yml --branch <branch> --limit 1    # then: /usr/bin/gh run watch <id> --exit-status
```

`<branch>` must be one the `signing` environment allows: `main`, or `signing` while its temporary
rule exists. On any other branch, the mac signing job fails on the environment's branch rule.
Expect the mac job green with `ok …: signed` for the zip's app and the dmg's app, and
package-smoke passing on the signed artifacts; the Windows job green with `ok …: unsigned` for
the installer, `TN3270.exe` and `Uninstall TN3270.exe` (it never signs, and checks that on every
run). The other four jobs are unaffected. A dispatch publishes nothing: `release-check`, `publish` and `github-release` run only
on a tag.

### Rotation and revocation

- **Developer ID certificate.** Apple's page for G2 says one year (see Apple step 2); the one
  actually issued on 2026-11-11 (03:16 UTC) has `notAfter=Dec 11 03:16:32 2027 GMT`, i.e.
  **13 months**. **Renew before 2027-12-11**, and record each new certificate's date here. Before
  it expires, repeat Apple steps
  1-3 and re-set `MAC_CERT_P12_BASE64` and `MAC_CERT_PASSWORD`. Apps signed and notarized before
  the expiry keep installing and running. A new certificate is needed only to sign new builds. To
  **revoke** it (because the `.p12` leaked), go to Certificates, Identifiers & Profiles →
  **Certificates** → the certificate → **Revoke** (Account Holder or Admin). **Revocation is
  retroactive: Apple says a Developer ID app signed with a revoked certificate "can no longer be
  installed nor launch if it's already installed"**. Every released mac build signed with it stops
  working, so revoke only for a compromise, and cut a new release signed with the new certificate.
- **App Store Connect API key.** It has no expiry. Revoke it from **Users and Access** → the API
  keys list → **Revoke Key**. Apple's revocation page still says the **Keys** tab, while its
  key-creation page says **Integrations → App Store Connect API → Team Keys**, so use whichever
  the site shows. Then generate a new key (Apple step 5) and re-set `APPLE_API_KEY_P8`,
  `APPLE_API_KEY_ID` and, if it changed, `APPLE_API_ISSUER`.
- **GitHub.** Removing a secret or variable from the environment makes the next signing run fail at
  package:gui, with `signing.cjs` naming the missing variable. The plan's Task 8 uses that as a
  mutation check.

### Sources (checked 2026-11-10)

- Apple, *Create a certificate signing request*:
  <https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/>
- Apple, *Create Developer ID certificates*:
  <https://developer.apple.com/help/account/certificates/create-developer-id-certificates/>
- Apple, *Replace Developer ID certificates* (G2 Sub-CA choice, one-year validity):
  <https://developer.apple.com/help/account/certificates/replace-developer-id-certificates>
- Apple, *Certificates overview* (Account Holder or Admin creates distribution certificates):
  <https://developer.apple.com/help/account/certificates/certificates-overview/>
- Apple, *Revoke a certificate*: <https://developer.apple.com/help/account/certificates/revoke-a-certificate/>
- Apple, *Developer ID* (revocation stops installed apps):
  <https://developer.apple.com/support/developer-id/>, and *Certificates* (expiry does not):
  <https://developer.apple.com/support/certificates/>
- Apple, *Creating API keys for App Store Connect API* (path, Admin, download once):
  <https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api>,
  and *Revoking API keys*: <https://developer.apple.com/documentation/appstoreconnectapi/revoking-api-keys>
- Apple, *App Store Connect API* help (Team Keys roles):
  <https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/>

The installed electron-builder (app-builder-lib 26.18.0, `node_modules/app-builder-lib/out`) was
read for `CSC_LINK` base64 decoding and the `APPLE_API_*` notarization variables (and, for the
abandoned Azure route, its `TrustedSigning` module and `Invoke-TrustedSigning` call).

### Abandoned: Azure Artifact Signing (NOT IN USE)

**Dropped 2026-11-11** (spec amendment of that date): the owner has no Azure subscription and
decided not to use Azure. Windows is to be signed through the Microsoft Store as an MSIX instead,
a later, separate design. **Nothing below is wired:** `package.yml` has no `azure/login` step, no
`AZURE_*` variable and no `id-token: write` in the package job, and `windows-latest` has no
`sign` key. What remains in code, inert and unit-tested: `signing.cjs`'s win32 branch
(`azureSignOptions` from `AZURE_SIGNING_ENDPOINT`, `_ACCOUNT`, `_PROFILE` and `_PUBLISHER`) and
`verify-signatures.mjs`'s Windows `signed` mode (signer `CN=` equal to `AZURE_SIGNING_PUBLISHER`).
This is kept as a record of what was designed, not as instructions. The repository and its
`signing` environment hold no Azure credential, so nothing here needs rotating; if any `AZURE_*`
variable was set on the environment, delete it.

Questions that were open when it was dropped, never measured: whether `Invoke-TrustedSigning`
(the `TrustedSigning` PowerShell module app-builder-lib 26.18.0 installs; Microsoft now points to
one named `ArtifactSigning`) picks up an `azure/login` session through `DefaultAzureCredential`;
whether `azure/login` succeeds when the app's only role is on a certificate profile; and how many
signatures a release costs. The design pinned `azure/login` to commit
`a641126d1b8aa4d1fa005f4f92df94a3a4c4c906` (v3.1.0; its annotated tag object is `053f7285…`), and
used seven `signing`-environment variables: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and
`AZURE_SUBSCRIPTION_ID` for `azure/login`, and the four `AZURE_SIGNING_*` above.

#### Former setup walkthrough (do not follow)

It needed Contributor (or Owner) on the Artifact Signing account to create the profile, and Owner
or User Access Administrator to assign the role.

1. **Check the validation.** Go to portal.azure.com, search for **Artifact Signing Accounts**, and
   open the account → **Objects** → **Identity validations**. Its status must be **Completed**,
   and it must be a **Public** validation, because only those can back a *Public Trust* profile.
2. **Certificate profile.** In the same account → **Objects** → **Certificate profiles** →
   **Create** → **Public Trust**. Enter a **Certificate Profile Name** (5-100 alphanumeric
   characters, unique in the account): `AZURE_SIGNING_PROFILE`. Leave **Program Type** at *None*.
   For **Verified CN and O**, pick the completed validation. Leave *Include street address* and
   *Include postal code* off unless you want them in every signature. Click **Create**.
   - The account's name is `AZURE_SIGNING_ACCOUNT`.
   - `AZURE_SIGNING_ENDPOINT` is the endpoint of the region the account was created in, in the
     form `https://<region code>.codesigning.azure.net`, for example `https://eus.codesigning.azure.net`
     for East US or `https://wus2.codesigning.azure.net` for West US 2. Microsoft's quickstart has
     the full table. The plan called this the account's *Account URI*, and if the account's
     **Overview** shows one, it should be the same URL. Microsoft's docs give only the region
     table, so check the two against each other. A region mismatch fails signing with
     `403 Forbidden`.
3. **Publisher.** The profile's **Certificate Subject Preview** (also on the profile's page once it
   is created) shows `CN=…`. Everything after `CN=`, up to the comma and exactly as written, is
   `AZURE_SIGNING_PUBLISHER`. electron-builder requires it as `azureSignOptions.publisherName`.
   app-builder-lib 26.18.0 does not pass it to `Invoke-TrustedSigning`, so the verifier is what
   holds it to the certificate: the signer's `CN=` must **equal** it.
4. **App registration.** Go to entra.microsoft.com (or portal → **Microsoft Entra ID**) → **App
   registrations** → **New registration**. Name it `tn3270-signing`, choose single tenant, add no
   redirect URI, and click **Register**. On its **Overview**, **Application (client) ID** is
   `AZURE_CLIENT_ID` and **Directory (tenant) ID** is `AZURE_TENANT_ID`. The ID of the subscription
   holding the Artifact Signing account (portal → **Subscriptions**) is `AZURE_SUBSCRIPTION_ID`.
   Create **no client secret**.
5. **Federated credential.** In the app → **Certificates & secrets** → **Federated credentials**
   tab → **Add credential**:
   - **Federated credential scenario:** *GitHub Actions deploying Azure resources*.
   - **Organization** `athornton`, **Repository** `tn3270`.
   - **Entity type** *Environment*, **GitHub environment name** `signing`.
   - **Name** `tn3270-signing-environment`.

   The subject fills itself in as `repo:athornton/tn3270:environment:signing`, with audience
   `api://AzureADTokenExchange`. Click **Add**. A wrong subject is accepted here without complaint
   and only fails at the token exchange, so check that it reads exactly this. Because the
   credential trusts only that environment, a token from any other job is refused.
6. **Role on the certificate profile.** The role is **Artifact Signing Certificate Profile
   Signer**. That is Microsoft's name for it since the rename from Trusted Signing (*Tutorial:
   Assign roles in Artifact Signing*, updated 2026-08-03). Before the rename it was *Trusted
   Signing Certificate Profile Signer*. **Write down the name the portal actually shows.**
   Microsoft's tutorial gives the portal route only at **account** scope (account → **Access
   control (IAM)** → **Add** → **Add role assignment**), which would let the app sign with every
   profile in the account. For the profile alone, it gives the Azure CLI:

   ```sh
   az role assignment create --assignee-object-id <service principal object ID> \
     --assignee-principal-type ServicePrincipal \
     --role "Artifact Signing Certificate Profile Signer" \
     --scope "/subscriptions/<sub>/resourceGroups/<rg>/providers/Microsoft.CodeSigning/codeSigningAccounts/<account>/certificateProfiles/<profile>"
   ```

   The service principal's object ID is under **Enterprise applications** → `tn3270-signing` →
   **Object ID**. It is *not* the Object ID on the app registration's Overview. If the profile's
   own page in the portal has **Access control (IAM)**, assigning the role there does the same
   thing.

Its sources (checked 2026-11-10):

- Microsoft, *Quickstart: Set up Artifact Signing* (profiles, regional endpoints; updated
  2026-10-08): <https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart>
- Microsoft, *Tutorial: Assign roles in Artifact Signing* (role names, scopes; updated 2026-08-03):
  <https://learn.microsoft.com/en-us/azure/artifact-signing/tutorial-assign-roles>
- Microsoft, *Set up signing integrations* (endpoint must match region, `DefaultAzureCredential`,
  three-day certificates): <https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations>
- Microsoft Entra, *Create a trust relationship … external identity provider* (GitHub federated
  credential fields and subject): <https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-create-trust>
- `azure/login` README (OIDC inputs, `id-token: write`): <https://github.com/Azure/login>

## Unsigned-app notes: CI artifacts, and the dmg

**The release mac app is signed** (*Code signing* above) from the first release built with this
setup. **Everything else is unsigned:** the mac `gui-*` artifacts of a push to main, a PR, any
branch push and a dispatch without `sign`; the **Windows installer in every case, releases
included** (until the planned Microsoft Store MSIX route); the Linux AppImages and `.deb`s in
every case; and any local `npm run package:gui`. Unsigned mode sets `identity: null` (from
`signing.cjs`) and
`CSC_IDENTITY_AUTO_DISCOVERY: false` (the workflow's global env). That disables mac code signing
outright, which is not the same as an ad-hoc signature. The verifier's `--expect unsigned` accepts
either no signature or an ad-hoc one.

**The `.dmg` itself is never signed**, even in a release. That is electron-builder's default, kept
on purpose. The `TN3270.app` inside it, like the one in the `.zip`, is signed, notarized and
stapled. Gatekeeper judges the app, so a release's mac app needs none of the macOS steps below.

For the unsigned builds, the workarounds still apply:

- **macOS**: Gatekeeper blocks a downloaded unsigned app. The route on current macOS is System
  Settings → Privacy & Security → *Open Anyway* after the first blocked launch, or
  `xattr -dr com.apple.quarantine /Applications/TN3270.app`. Checked by the user on 2026-11-08 on
  Apple Silicon: the fully unsigned build runs once permitted via *Open Anyway*. It is cumbersome,
  but not refused.
- **Windows** (every installer, releases included): SmartScreen flags the installer, and
  *More info → Run anyway* gets past it.

## Store probe

**Built 2026-11-12 on branch `store-probe`, merged to `main` as `559ea78`.** Spec
`docs/superpowers/specs/2026-11-11-store-probe-design.md` (its *Amendment 2026-11-12* supersedes
the parts it names), plan `docs/superpowers/plans/2026-11-11-store-probe.md`. Both stores are
planned (Mac App Store, and the Microsoft Store as an MSIX), but nothing goes to either before
feature parity with x3270. Until then, every CI run builds a **stand-in** for each store's package,
confines it the way that store would, and launches it. A feature that breaks under the App Sandbox
or inside an MSIX then fails the PR that adds it, not the submission months later.

**The parity gate.** Feature parity is tracked in `docs/parity.md` (generated from
`docs/parity/checklist.yaml` and `docs/parity/x3270-names.json` by `scripts/parity.mjs`); store
submission requires `node scripts/parity.mjs gate` to exit 0, which it does only when `check`
reports no problem, every name in `docs/parity/x3270-names.json` is covered by a row, and every
row is `ours` (with a `docs/live-testing.md` heading or `n/a` as its live evidence, or
`unwitnessed` that the user has accepted), `deferred` or `skipped`. The weekly
`.github/workflows/parity-upstream.yml` workflow re-runs `scripts/parity-extract.mjs` against
x3270's newest tagged GA and fails if it is newer than the committed
`docs/parity/x3270-names.json`, or, if it is the same tag, if re-extracting that tag does not
give exactly the committed file; it runs only from the default branch. To check by hand, run
`node scripts/parity-extract.mjs --upstream docs/parity/x3270-names.json` (exit 1 means a newer
GA exists, or the committed file no longer matches its own tag). To regenerate on that new GA:
1. run `node scripts/parity-extract.mjs --tag <tag>`;
2. cross-check by hand against the x3270 wiki (https://x3270.miraheze.org: its command-line
   options page and `Category:Actions`), since `x3270.man` is only a stub pointing there; the wiki
   tracks the development release, so names newer than the GA are expected differences (parity
   spec, Amendment 3b);
3. cover whatever new names it adds to `docs/parity/x3270-names.json` with rows in
   `docs/parity/checklist.yaml`.

**Nothing is uploaded or submitted.** No `upload-artifact` path names `.appx` or `mas-universal`,
the `gui-*` upload is exactly the five one-level globs (`*.AppImage *.deb *.dmg *.zip *.exe`), and
`packages/core/test/workflow.test.ts` pins both. If an `.appx` ever reached a release anyway,
`release-notes.mjs --check-installers` refuses any unexpected file.

The step is `store probe` (`node scripts/store-probe.mjs artifacts/gui`), on the matrix entries
with `probe: true`: `macos-latest` and `windows-latest`. It runs on **every** event, tags included,
after package:gui and both verify steps, and before package-smoke and the uploads. A tag whose
probe fails does not release, because `release-check` needs `package`.

### What is built and launched

- **macOS: Electron's MAS build, ad-hoc signed into the App Sandbox.** A separate step (matrix key
  `masbuild`, `macos-latest` only, after both verify steps) runs
  `npm run package:gui -- --mac mas --universal -c.mac.identity=null`. It is `-c.mac.identity`,
  not `-c.mas.identity`: electron-builder turns the string `null` into a real null only for
  `config.mac`, which the mas config inherits. A null identity makes no `.pkg` and leaves an
  unsigned `artifacts/gui/mas-universal/TN3270.app`. The step has no signing env, so it never signs
  or notarizes, on a signing run too. The probe copies that app into scratch (under `RUNNER_TEMP`),
  sets `ElectronTeamID` = `H68TN685J4` in its `Info.plist` (Electron's MAS guide requires it), and
  signs it ad hoc, inside out:
  1. the dylibs under `Contents/Frameworks`, then the frameworks with `--deep`;
  2. the helper apps in `Contents/Frameworks` with `entitlements.mas.inherit.plist`
     (`app-sandbox`, `inherit`);
  3. `Contents/Library/LoginItems/*.app` with `entitlements.mas.loginhelper.plist`
     (`app-sandbox` only);
  4. the app with `entitlements.mas.plist` (`app-sandbox`, `network.client`,
     `files.user-selected.read-write`, `cs.allow-jit`, `cs.allow-unsigned-executable-memory`, and
     `application-groups` = [`H68TN685J4.io.github.athornton.tn3270`]).

  Then `codesign --verify --deep --strict` must pass, naming no unsigned subcomponent. The three
  files are in `packages/gui/resources/` and follow Electron's `mac-app-store-submission-guide.md`.
  **The application group is in the main file only**: with it on the helpers as well (spike
  variant C), the app crashes with `GPU process isn't usable`. The ordinary (Developer ID) Electron
  build cannot be the stand-in: under the sandbox it dies at `mach_port_rendezvous_mac.cc:159` on
  every launch, with or without the group.
- **Windows: the appx, installed as an MSIX.** `win.target` builds an x64 `appx` beside the NSIS
  `.exe` (`TN3270-<v>-win-x64.appx`, `appx.minVersion` `10.0.17763.0`), with an app execution
  alias, `tn3270-gui.exe`, from `packages/gui/resources/appx-extensions.xml`. The alias is how a
  packaged app is started with arguments and package identity. The probe copies the appx into
  scratch and makes a **throwaway self-signed certificate** whose subject is the placeholder
  publisher, with the code-signing EKU. It imports it into `LocalMachine\TrustedPeople` on that
  runner only, signs with the newest **Windows SDK** `signtool.exe` (under
  `C:\Program Files (x86)\Windows Kits\10\bin\<version>\x64\`, chosen by version number; never
  electron-builder's winCodeSign one, which cannot sign an appx), runs `Add-AppxPackage`, and
  launches through the alias. The default manifest is `Windows.FullTrustApplication`, so this is
  package identity with redirected AppData and registry writes, not a strict sandbox.

Each route then gets package-smoke's checks (`scripts/package-checks.mjs` `CHECKS`, shared with
package-smoke): replay `synthetic-ispf-like.trace` and draw the golden; with no host, have the
Connect dialog reach a throwaway telnet server; and save the replayed screen (`savesScreen`, under
"The rule" below). On macOS the trace and the user-data directory are
staged inside the container, where the sandbox allows them.

**The host list on both routes** (spec `2026-12-02-host-list-design.md`, *Testing*). Before its
launch, `dialogConnects` writes a two-entry `ibm_hosts` into the launch's user-data directory. That
is the GUI's default hosts file, and on macOS it is inside the container. On these two routes the
check also requires the app's seam line `hosts: 2 entries from <that path> (0 problems)`, which
shows that the packaged app finds and reads its default file. The line is the ok line's note.
package-smoke stages the file too but does not require the line, because the AppImage runtime
holds the app's stdout.

The mac route then runs a third check, `hostsOutsideSandbox`. It launches with no host and with
`-hostsfile` naming a copy in the probe's scratch, outside the container. Three things must
happen:
- the app prints `hosts: error (<path>)`;
- the Connect dialog's notice reads `cannot read hosts file <path>: <reason> (outside the app's
  sandbox)`;
- the dialog's submit still reaches a plaintext server.

Reading outside the container is deliberately unsupported under MAS (a file picker or a
security-scoped bookmark is deferred). So the check pins the refusal and its wording, and no
entitlement is added. Windows has no such check, because a full-trust MSIX reads any path and the
suffix never applies there.

Cleanup runs on every path: processes by PID (never by name), the container and the scratch on
macOS; on Windows `Remove-AppxPackage` of exactly the installed full name, the certificate from
both stores, the pfx and cer, and the scratch.

### The confinement proofs

Confinement comes first, and without it nothing else counts: the checks are not run.

- **macOS:** the signature must entitle `com.apple.security.app-sandbox`. Then the app, launched
  with `TN3270_GUI_PROBE=1`, must print `probe: sandbox=io.github.athornton.tn3270 ...` (its own
  `APP_SANDBOX_CONTAINER_ID`), and `~/Library/Containers/io.github.athornton.tn3270` must exist.
- **Windows:** `Get-AppxPackage` must list exactly one `TN3270.Probe` package, the app must report
  `windowsStore=true` (Electron's `process.windowsStore`), and the process the alias started must
  have that package's full name, measured from outside the app (`GetPackageFullName` of its pid).
- **Both:** after its probe line, the confinement launch must hold: show the Connect dialog, or
  still be running 5 s later. A crash right after a good probe line is the variant-C shape.

Output is `ok <route>: <check>` or `FAIL <route>: <reason>`, plus `time <phase>: <s>s` lines.
Success is counted, not assumed: exit 0 only when every required ok line was printed and no FAIL
was (`mac-sandbox`: signed, confined, the three checks, the hosts file outside the container and
the screen save outside the container, 7; `win-msix`: confined and the three checks, 4). Exit 1 on any FAIL, 2 on a setup problem (no
artifact, no signtool, the alias not on PATH). `STORE_PROBE_ECHO=1`, set in CI, logs every
command and its raw output.

**It refuses to replace what it did not make.** If the container already exists (macOS), or a
`TN3270.Probe` package is already installed (Windows), the probe exits 2 unless it is on a
GitHub-hosted runner (`GITHUB_ACTIONS=true` and `RUNNER_ENVIRONMENT=github-hosted`) or
`STORE_PROBE_FORCE=1` is set. The cleanup removes the container and the package, and on anyone
else's Mac the container may be their real TN3270 data. A GitHub-hosted runner is fresh per job,
so anything there is ours. `CI=true` alone is not enough: self-hosted runners and `act` set it too,
and a self-hosted Mac may be the owner's own machine.

### Cost

Run 43144824628 (the first green run with the probe, 44284b8) against main's run 43065643116 (the
last green run without it, db5a93d), whole jobs: **macos-latest 345 s against 382 s, and
windows-latest 243 s against 273 s**. The jobs got shorter because the same branch fixed
package-smoke's exit tail (44284b8): it waited out a timer left from each launch race, so its step
went from 121 s to 8 s on macOS and from 127 s to 16 s on Windows. The probe's own steps: the MAS
build 23 s and the probe 11 s on macOS; the probe 25 s on Windows, where the appx also lengthened
package:gui from 36 s to 52 s. This is the input for reconsidering "every run".

### The spike that settled the recipe

Four dispatch-only rounds on `store-probe`; the spec's Amendment has the full table. The spike job
and its scripts (`scripts/spike/mac-sandbox.sh`, `win-appx.ps1`, `appx-extensions.xml`) were removed
once the probe was proven; they are in git at bcdb031, the last commit that has them.

- **43110403997:** macOS enforces the sandbox on an ad-hoc copy launched from the shell (the
  container appears, the kernel logs denials). makeappx accepts the inline-namespaced `uap5` alias.
  electron-builder's winCodeSign signtool cannot sign an appx.
- **43112504521:** Windows works end to end with the Windows SDK signtool (10.0.26100.0): install,
  alias on PATH, arguments and environment passed, `windowsStore=true`, golden MATCH. A direct
  launch of the installed exe has package identity too. macOS: ordinary Electron dies at
  `mach_port_rendezvous_mac.cc:159`; the `mas` target builds with a null identity.
- **43114227702:** ordinary Electron still dies there when properly sandboxed with
  `application-groups`, so it is ruled out. The MAS build has a login helper, which must be signed
  too.
- **43115293433:** the MAS build works with Electron's entitlement split: `sandbox=` the bundle id,
  golden MATCH with inputs in the container, and a read outside it DENIED. The group on the helpers
  as well crashes with `GPU process isn't usable`.

### Mutations

Each a temporary commit on `store-probe` and its revert, from 44284b8, `-f sign=false`. Each also
skipped the one unit test that pins the mutated setting, since the unit tests run first and would
otherwise stop the job before the probe; so the unit tests catch all four as well. The FAIL lines
are verbatim:

- **1, the main entitlements without `app-sandbox` (run 43146283873):**
  `FAIL mac-sandbox: the signature does not entitle com.apple.security.app-sandbox (codesign -d --entitlements); not launched`
- **2, `application-groups` in the inherit file too (run 43147299556):** the probe line still said
  `sandbox=io.github.athornton.tn3270`, then Chromium's `GPU process isn't usable. Goodbye.`, and
  `FAIL mac-sandbox: the app did not hold after its probe line: it exited within 5 s without showing the Connect dialog (a crash, as variant C's "GPU process isn't usable")`
- **3, Windows launching `artifacts\gui\win-unpacked\TN3270.exe` instead of the alias (run
  43146283873, with mutation 1):**
  `FAIL win-msix: the app reports windowsStore=false: it has no package identity` and
  `FAIL win-msix: the started process's package is none (APPMODEL_ERROR_NO_PACKAGE), not TN3270.Probe_0.1.4.0_x64__5j71tdef09jdy`.
  Not the installed exe: a direct launch of that has identity too (43112504521), so it would not be
  a mutation.
- **4, `network.client` removed from the main file (run 43148372652):** signed, confined and golden
  ok, then
  `FAIL mac-sandbox: with no host, opens the Connect dialog and connects: missing: IAC WILL TERMINAL-TYPE within 10 s of the submit; server saw 0 connection(s), bytes (none); exit null signal SIGKILL, stdout "connect: dialog shown\nconnect: submitted\nconnect: error cannot connect to 127.0.0.1:49421: connect EPERM 127.0.0.1:49421 - Local (0.0.0.0:0)\nconnect: dialog still open", stderr "cannot connect to 127.0.0.1:49421: connect EPERM 127.0.0.1:49421 - Local (0.0.0.0:0)\n"`

The clean run after the reverts, 43149256628 (b9c6199, the tree of 44284b8), was green with all
seven ok lines.

The host list's checks (spec `2026-12-02-host-list-design.md`, *Testing*) were mutated
separately, in one temporary commit (`77329fe`) on the throwaway branch `host-list-mutations`, from
`6323198`, `-f sign=false`, never merged. Its two mutations are independent: 5 reaches only the
outside-container check and 6 only `dialogConnects`. It skipped the four unit tests that pin the
mutated `stageHostsFile` path (`packageChecks.test.ts`: *stageHostsFile writes HOSTS_TEXT to
<userData>/ibm_hosts…*, *a staged route: every path the app gets is the stage's…*, *dialogConnects
stages ibm_hosts on every route…*; `storeProbeHosts.test.ts`: *the paths: the app's default is
where stageHostsFile writes…*) for the reason above; no unit test pins main's `sandboxed:` value.
Run 47190498027; the matrix is fail-fast, so Windows' failure canceled the macOS job, which was
re-run alone in the same run. The FAIL lines are verbatim (paths shortened only where marked):

- **5, the host list's MAS suffix off (`sandboxed: false` in main's `loadHostsFile` call):**
  `FAIL mac-sandbox: a -hostsfile outside the container is refused, saying so, and the app still connects: missing: a "connect: dialog notice cannot read hosts file /Users/runner/work/_temp/tn3270-store-probe-E55D3H/hosts-outside-t6wjTc/ibm_hosts: ... (outside the app's sandbox)" line; server saw 1 connection(s)`,
  its stdout showing `hosts: error (…/ibm_hosts)` and the notice `cannot read hosts file …: EPERM
  operation not permitted` with no suffix: the sandbox's denial is `EPERM`, as item 5 assumes.
- **6, the staged default written as `ibm_hosts.off` (`stageHostsFile`):** `mac-sandbox` 3 of 5
  (with 5) and `win-msix` 2 of 3, with
  `FAIL mac-sandbox: with no host, opens the Connect dialog and connects: missing: "hosts: 2 entries from /Users/runner/Library/Containers/io.github.athornton.tn3270/Data/probe-2/user-data/ibm_hosts.off (0 problems)" on stdout (the default hosts file, in the stage's userData)`
  (the app said `hosts: none (…/probe-2/user-data/ibm_hosts)`) and
  `FAIL win-msix: with no host, opens the Connect dialog and connects: missing: "hosts: 2 entries from D:\a\_temp\tn3270-store-probe-Iu65vK\connect-wvbMad\user-data\ibm_hosts.off (0 problems)" on stdout (the default hosts file, in the stage's userData)`
  (the app said `hosts: none (…\user-data\ibm_hosts)`).

The clean run, 47184374847 (`6323198`), was green with mac-sandbox 5 of 5 and win-msix 3 of 3.

### The rule

**Any feature that touches files outside the app's own data, starts other processes, or opens a
new kind of network connection adds a probe check here when it lands.** Its PR names the
entitlement or capability it needs, or says why it needs none. The probe covers the three smoke
checks: a replayed trace, an outbound telnet connection (`network.client`), and a screen save
into the app's own data (below). It also covers the host list's file reads. On both routes the app reads the default `ibm_hosts` inside its own data.
On macOS the sandbox refuses a `-hostsfile` outside the container and the app reports it; the
host list needs no entitlement for that. File transfer's file dialogs, for example, rely on
`files.user-selected.read-write`, which no check exercises yet.

**Save Screen Contents** (print-screen plan Task 11b). The probe cannot click a save dialog, so
both checks use the `TN3270_GUI_SCREEN_PATH` seam, which returns a path instead of showing the
dialog, and replay `synthetic-ispf-like.trace` with `TN3270_GUI_KEYS=wait:OPTION ===>,menu:save-screen`.
`savesScreen`, in `CHECKS` and so on every package-smoke route as well as both probe routes, names
`screen.txt` in the launch's user-data directory (inside the container on macOS); the file must
match `packages/fixtures/print/synthetic-ispf-like.txt` byte for byte. `saveOutsideSandbox`, on
the mac route only (`MAC_CHECKS`), names a file in the probe's scratch, outside the container: the
file must not appear, the app must print `screen save failed: EPERM: ...` naming it (EACCES is
accepted too), and it must still exit 0. Together they prove that the save path runs in the
confined app and that a refusal is reported. They do not prove the grant a real save needs,
`files.user-selected.read-write`, because no dialog is shown; nor Print Screen, which needs
`com.apple.security.print` (now in `entitlements.mas.plist`), because nothing prints.

### Placeholders until submission

The identity values are **placeholders** until piece 3 (submission) replaces them with the names
reserved in Partner Center and App Store Connect: `appx.identityName` `TN3270.Probe`,
`appx.publisher` `CN=TN3270 Store Probe`, `appx.publisherDisplayName` `TN3270 store probe`, and
the entitlements files marked PLACEHOLDER. The Team ID `H68TN685J4` (in `ElectronTeamID` and the
application group) is not one of them, and is not secret: it is in every signature we ship.

## Release history

What changed for users in each release is `CHANGELOG.md`; this records how each was released.

- **0.1.0**, 2026-11-08: tag `v0.1.0` (`c30ad98`), published by hand from CI run 42504570737's
  `npm-tarballs`. Every registry `dist.shasum` matches that artifact's tarball. (A `0.0.0-stage`
  version of each package had gone up 76 s earlier; it was deprecated "not a release" on
  2026-11-09.)
- **0.1.1**, 2026-11-09: tag `v0.1.1` (`e95b932`), published by hand from CI run 42563103808's
  `npm-tarballs`; every registry `dist.shasum` matches. In it: the GUI Connect dialog stays open
  and retries on failure; the TUI prompts for a host when given none at a terminal; a 30 s
  plaintext connect deadline; a down or misspelled host is worded as a connect failure even with
  TLS on; the Node floor is 20.19. Verified from the registry: `@tn3270/tui@0.1.1` installed on
  Node 20.19.2 with no engine warning, and its prompt reached the Hercules VM after a TLS round.
  Published by hand because trusted publishing did not exist yet; see above for why that attempt
  initially published nothing.
- **0.1.2**, 2026-11-09: **never published; the version is skipped.** The first release by tag: the
  run (42672755833) passed all six jobs and `release-check`, the user approved `publish`, and
  `publish.mjs` then handed npm `tarballs/tn3270-core-0.1.2.tgz` -- a relative path with ONE slash,
  which npm reads as GitHub shorthand, so it tried `git ls-remote ssh://git@github.com/tarballs/
  tn3270-core-0.1.2.tgz.git` and failed. Nothing reached the registry (core failed first, and the
  script stops at the first failure). A re-run replays the tagged commit's script, so it could not
  be fixed in place; the fix (absolute paths, and the every-push dry run moved to the release jobs'
  `tarballs/` directory) went to `main` and the `v0.1.2` tag was deleted. The run also met a GitHub
  Actions outage (incident from 18:12 UTC): attempt 1 created only three of the six matrix jobs.
- **0.1.3**, 2026-11-09: **the first release published by the tag workflow**, and the proof of it.
  Tag `v0.1.3` (`ebd2100`), run 42691997098: six jobs and `release-check` green, approved by the
  user, then `published 0.1.3: 8 new, 0 already there, registry verified`. Checked independently
  afterwards: every registry `dist.shasum` equals that run's tarball; the publisher is "GitHub
  Actions", not a user; each version carries an SLSA v1 provenance attestation naming
  `athornton/tn3270`, `.github/workflows/package.yml` at `refs/tags/v0.1.3`, commit `ebd2100`, a
  GitHub-hosted runner and run 42691997098; and `npm audit signatures` on a fresh install of
  `@tn3270/tui@0.1.3` reports verified registry signatures and verified attestations for all four
  packages it pulls in. No user-facing change from 0.1.1 beyond the release machinery.
- **0.1.4**, 2026-11-10: **the first release with a GitHub release**, and the proof of it. Tag
  `v0.1.4` (`64ab680`), run 42747736953. All eight npm packages went up on the first approval
  (each `+ @tn3270/...@0.1.4`, with provenance), but `publish`'s read-back FAILED for core, web and
  gui: the registry recorded them 2.5–3 minutes after `npm publish` reported them, past the old
  2-minute deadline. "Re-run failed jobs" plus a second approval recovered it as designed —
  `publish` skipped all eight as identical, its read-back passed, and `github-release` ran. The
  read-back deadline is now ten minutes (`scripts/publish.mjs`). Verified independently: every
  registry `dist.shasum` equals the run's tarball; the release `v0.1.4` (published, not a draft;
  the repository's latest) holds the seven installers and `SHA256SUMS`, which passes
  `sha256sum -c`, every installer byte-identical to the run's `gui-*` artifact; its notes hold
  the install header, the 0.1.4 `CHANGELOG.md` entry and the first-parent commits since v0.1.3.
  The `macos-26-intel` job had flaked once on `main` for this commit (`hdiutil: couldn't eject ...
  Resource busy` building the `.dmg`; a re-run passed) but passed first time on the tag run.
- **0.2.0**, 2026-12-18: tag `v0.2.0` (`abf2c8a`), run 50229016336, green first time: six jobs,
  `release-check`, then `published 0.2.0: 8 new, 0 already there, registry verified` after the
  user's approval, then `github-release` (`v0.2.0 holds exactly the 8 files of installers`). The
  release is published, not a draft, and is the repository's latest. Every package's registry
  `latest` is 0.2.0, with `license` fields matching the manifests. In it: 15c's code pages (all 32
  of x3270's single-byte pages, the Options → Code Page menu, the ascii transfer remap), the GUI's
  host list and other fonts, the pre-0.2.0 US-spelling rename (`ConnectCanceledError`,
  `FONT_LICENSE_FILE`), and the x3270 notices the GUI bundle had been missing. On `main`, the
  release commit's push run hit a lost `macos-26-intel` runner ("The hosted runner lost
  communication with the server") during mac packaging; "Re-run failed jobs" passed.
