# Signing the desktop app and its updates

The updater only installs a release whose file matches a signed `SHA256SUMS`.
Until `update-key.js` holds a public key, it sends the user to the releases page instead.

## In-place updates (electron-updater)

The app checks GitHub releases with `electron-updater`, downloads in the background and offers "Restart to update".
Before `quitAndInstall` it checks the downloaded file against the signed `SHA256SUMS` of that release; if the check fails it does not install.
Each release must carry, next to the installers:

- `runelay-mac-arm64.zip`, `runelay-mac-x64.zip` and `latest-mac.yml` (both archs come from one `dist:mac` run, so one `latest-mac.yml` lists both)
- `latest-linux.yml` and `latest-linux-arm64.yml` for the AppImages, `latest.yml` for the NSIS `.exe`
- the `.blockmap` files, for differential downloads

`SHA256SUMS` covers the `.dmg`, `.zip`, `.exe` and `.AppImage` files.
On macOS, Squirrel.Mac only accepts an update signed like the running app, so in-place updates need the Developer ID setup below.
An ad hoc signed app skips `electron-updater` and keeps the old flow: download the signed `.dmg` or open the releases page.

## When macOS runners are unavailable

Tag pushes and manual releases build all three platforms by default.
For a planned local Mac build, select `local_mac` when dispatching `release`.
This still creates the tag, publishes the container image and MCP entry, and uploads the Linux and Windows artifacts.
The GitHub release stays unpublished until you finish these steps.

1. Confirm the image and both desktop jobs succeeded. Save the release run ID.
2. On a Mac with a clean checkout of that tag, run `bun install --frozen-lockfile` at the root and `npm ci` in `desktop`. Confirm the desktop version matches the tag, then run `npm run dist:mac` in `desktop`.
3. Create a draft release for the existing tag. Attach both architectures' `runelay-mac-*` files, including blockmaps, and `latest-mac.yml` from `desktop/dist`.
4. Dispatch `release with a local mac build` with the same tag and run ID. It checks the tagged commit and versions, signs the manifest and publishes the draft as latest.

If a hosted Mac job failed, reuse the successful Linux and Windows artifacts from that run with the same procedure.
Check that the tag is intended to become latest before publishing.

## Update manifest (ed25519)

1. Once, on a trusted machine: `node scripts/sign-update-manifest.js --generate-key > update-signing.pem`.
   This writes the public key into `update-key.js` (commit it) and prints the private key.
2. Store the private key as the GitHub secret `RUNELAY_UPDATE_SIGNING_KEY`, then delete the local file.
3. In the release job, after downloading the desktop artifacts and before `gh release create`:
   `RUNELAY_UPDATE_SIGNING_KEY="${{ secrets.RUNELAY_UPDATE_SIGNING_KEY }}" node desktop/scripts/sign-update-manifest.js dist/desktop`.
   It adds `SHA256SUMS` and `SHA256SUMS.sig` to `dist/desktop`, which the existing `dist/desktop/*` upload publishes, along with the `latest*.yml` and `.blockmap` files.
4. Both release workflows run `bun desktop/scripts/verify-release.js dist/desktop "$TAG"` before publishing.
   This checks the signature with the app's public key, compares all seven installers with the signed hashes and checks each update feed against the tag and expected filenames.
   Both Mac architectures require a DMG and a ZIP. Only the ZIPs belong in the Mac update feed.

## macOS (Developer ID, hardened runtime, notarization)

`hardenedRuntime` is on, with `build/entitlements.mac.plist`. Local builds stay ad hoc (`identity: "-"`).
For releases, drop `CSC_IDENTITY_AUTO_DISCOVERY: "false"`, pass `-c.mac.identity="Developer ID Application: <name> (<team>)" -c.mac.notarize=true` and set:

- `CSC_LINK`: base64 of the Developer ID Application `.p12`
- `CSC_KEY_PASSWORD`: its password
- `APPLE_API_KEY` (path to the `.p8`), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`: App Store Connect key for notarization

With a real Developer ID, remove `com.apple.security.cs.disable-library-validation` from the entitlements.

## Windows (Authenticode)

- `WIN_CSC_LINK`: base64 of the code signing `.pfx` (or an EV/cloud signing setup supported by electron-builder)
- `WIN_CSC_KEY_PASSWORD`: its password
