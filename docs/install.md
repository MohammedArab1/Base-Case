# Install an unsigned build

The alpha builds are ad-hoc signed but not Developer ID-signed or notarized.
They are safe to run locally, but macOS Gatekeeper will block the first launch.
The app is not malware; Apple has no notarization ticket to verify.

For a guided first run, see `quickstart.md`. After installing, open
**Settings → Diagnostics → Run self-test** to verify the database, content,
judge, and bundled runtimes.

Do not disable Gatekeeper or SmartScreen globally. Use the per-app steps below.

Both installers bundle pinned Python 3.12.15, Node 24.22.0, Temurin 25, and Go
1.27 runtimes, so a clean machine does not need any of them installed.

## macOS

Release builds are produced for both Apple Silicon (`arm64`) and Intel (`x64`).
The judge and bundled runtimes are built for the same architecture as the app.

- **Apple Silicon (M1/M2/M3/M4):** use the `arm64` DMG.
- **Intel Macs:** use the `x64` DMG.
- A Rosetta installation prompt on an Apple Silicon Mac means you downloaded the
  `x64` build. Close it and download the `arm64` build instead. If you
  deliberately need to run the Intel build, install Rosetta with
  `softwareupdate --install-rosetta --agree-to-license`.

### From a GitHub Actions artifact

The `base-case-macOS` artifact is a ZIP containing both architectures, their
ZIPs, and `SHA256SUMS.txt`.

1. Download and extract the artifact ZIP.
2. Verify the DMG you intend to use:

   ```sh
   shasum -a 256 "Base-Case-0.3.1-alpha-arm64.dmg"
   ```

   Compare the result with the matching line in `SHA256SUMS.txt`.

3. Open the DMG and drag **Base Case** to `Applications`.
4. Double-click **Base Case** once. macOS blocks it and shows:
   **“Apple could not verify ‘Base Case’ is free of malware that may harm your
   Mac or compromise your privacy.”**
5. Open **System Settings → Privacy & Security**. Scroll to the **Security**
   section, find the blocked **Base Case** entry, and click **Open Anyway**.
   Authenticate with Touch ID or your password, then confirm **Open** in the
   final dialog.
6. The app launches and subsequent launches work normally.

The **Open Anyway** button appears only after a blocked launch attempt; if it is
missing, double-click the app again and reopen the pane. On older macOS versions
you may see **“unidentified developer”** instead, with a Control-click **Open**
option. Both messages mean the same thing: the build is not notarized.

### Why this message differs from “unknown developer”

macOS shows **“Apple could not verify … free of malware”** when Gatekeeper cannot
find a valid Developer ID signature and notarization ticket. Recent macOS
versions removed the right-click bypass and require the per-app **Open Anyway**
flow. The older “unidentified developer” wording is the same underlying trust
problem. A local ad-hoc signature validates the bundle but is not an Apple
identity, so the OS still requires explicit approval.

Making this prompt disappear requires an Apple Developer Program membership,
a **Developer ID Application** certificate, notarization with Apple, and
stapling the ticket to the app. That work is accepted as out of scope for this
side-project alpha (B12 closed by owner decision); see
`docs/project/open-blockers.md`. Do not disable Gatekeeper globally.

### “Base Case is damaged and can’t be opened”

This usually means macOS quarantined the downloaded app. The build is ad-hoc
signed but not notarized. Only do this for a build you trust:

```sh
xattr -dr com.apple.quarantine "/Applications/Base Case.app"
open "/Applications/Base Case.app"
```

If the warning persists, verify the SHA-256 checksum against
`SHA256SUMS.txt` and download the artifact again. Do not disable Gatekeeper
globally. A “damaged” message from artifacts built before the ad-hoc signing
fix is expected; newer builds have a valid bundle signature.

## Windows

1. Download the `.exe` installer (NSIS) or the `.zip`.
2. Run the installer. SmartScreen may show **Windows protected your PC**.
3. Choose **More info → Run anyway**. Verify the SHA-256 checksum from
   `SHA256SUMS.txt` before running.
4. The assisted installer asks whether to install for the current user or all
   users, and lets you choose the folder. The per-user default is
   `%LOCALAPPDATA%\Programs\Base Case`; choosing the all-users mode or a custom
   folder changes the path and makes uninstall request elevation.
5. Windows 10 21H2+ or Windows 11 x64 is required.

The installer bundles pinned Python, Node, Java, and Go runtimes, so a clean
machine does not need any of them installed. Settings → Judge runtimes shows
`bundled` for all when the packaged runtimes are healthy. Development builds
fall back to `system` runtimes when the bundled packs are absent; in that case
install Python from python.org with "Add python.exe to PATH" selected, Node, a
JDK (including `javac`), and Go 1.27+. If `python` or `python3` resolves to the
Microsoft Store alias stub, disable those App Execution Aliases in Windows
Settings.

The uninstaller removes the application files, shortcut, and uninstall entry. It
may leave an empty install folder behind; deleting it manually is safe. User
data under `%APPDATA%\Base Case` is preserved by design.

## Verify or repair bundled runtimes

Development builds fetch pinned runtimes into `build/runtime`:

```sh
pnpm runtimes:fetch
pnpm runtimes:verify
```

Use `pnpm runtimes:fetch --force` to re-download and replace a missing or
corrupt pack. The manifest and SHA-256 values live in `runtimes.json`; the
license files are copied next to each runtime. The Java pack is assembled with
`jlink` from the host JDK and the target platform's JMODs, so the first fetch
downloads both archives. The Go pack is the official Go 1.27 distribution with
compiler source, tests, docs, and unused tools stripped.

## Verify a download

Download `SHA256SUMS.txt` from the same release, then compare:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

On Windows, use `Get-FileHash -Algorithm SHA256 <file>` in PowerShell and
compare the output with the matching line in `SHA256SUMS.txt`.

## Reporting install problems

Open a bug report with the OS version, artifact name, checksum, and the exact
warning text. Do not attach API keys or personal files. For security issues,
follow `SECURITY.md`.
