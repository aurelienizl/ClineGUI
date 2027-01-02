# Developing ClineGUI

Read the [architecture guide](ARCHITECTURE.md) for process boundaries, repository layout and extension points. The pinned [Cline SDK skill](.agents/skills/cline-sdk/SKILL.md) describes the runtime API. Keep application changes and their regression tests together.

See the [v2.5.0 architecture review](docs/architecture-review.md) for proposed improvements and the [validation checklist](docs/validation.md) for pilot acceptance tests.

## Development

Run these commands from the repository root. The Linux wrapper uses Docker with Node 24, Go, Git, the PTY toolchain and a virtual display. Install once, then run the checks.

```sh
./dev npm ci
./dev node node_modules/electron/install.js
./dev verify
```

| Command                | Scope                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `./dev verify`         | Formatting, Go vet, Svelte and TypeScript diagnostics, unit and integration tests, production build and Electron workflow |
| `./dev npm run format` | Format project sources, tests, configuration and Markdown                                                                 |
| `./dev npm run check`  | Type checks and Svelte diagnostics, including unused code and indexed reads                                               |
| `./dev npm test`       | Test workspace I/O, connections, SDK behavior, turn configuration, extension packaging and Typst                          |
| `./dev desktop-test`   | Rebuild and run Electron under Playwright. Set `CAPTURE=1` to save screenshots in `release/`.                             |
| `./dev npm run build`  | Rebuild the renderer, main process, preload and utility process into `dist/`                                              |

Each desktop scenario has its own Electron profile, temporary repository and model server. For a focused run on the current build, use `./dev desktop-test conversation` or `./dev desktop-test retries`. Other suites are `controls`, `workspace`, `customization`, `task`, `delegation` and `scrolling`. Run `./dev npm run build` first after changing the application.

The wrapper builds the Docker image before starting the test container. The image build can require network access for base images, system packages and pinned extension archives. Verification and desktop runs disable external networking inside the test container. They use a loopback model server, a disposable Git repository and a stubbed folder picker. The Playwright launcher disables Chromium sandboxing on Linux. Test ordinary sandboxed startup separately.

For an optional live check, run `./dev live-test` after building. It uses `URI` (an HTTPS API base URL), `MODEL` and `OPENROUTER_API_KEY` from the ignored local `.env`. The driver fills the settings form in a disposable profile and makes a billable text-only request using a synthetic workspace. Use `./dev live-test code` for a billable multi-request coding test with a disposable Python fixture. The driver accepts the fixture edit, its test command and notebook updates. Use `./dev live-test memory` to check whether the configured model saves a synthetic build ID and cause without an explicit request to remember them. Only notebook writes are approved in this scenario. These opt-in checks can incur API charges and depend on the configured model. CI skips them.

For native development use Node 24, npm, Go 1.26 or newer, GNU Make, Git and a native build toolchain for node-pty. Run `npm ci`, `node node_modules/electron/install.js` and `npm start` in a desktop session. Run `npm run verify` with a display available. Keep platform-specific installations of `node_modules` separate.

## Changing the code

- For an IPC operation, declare the input and result in [Commands](src/shared/api.ts), implement the handler in [main](src/desktop/main.ts) and validate runtime input there. Keep Node and SDK imports out of the renderer. Use [private worker messages](src/shared/runtime.ts) for resolved credentials and SDK work.
- Put deterministic module tests in `test/`. For a desktop scenario use [the fixture](test-desktop/fixture.mjs), stage a response with `server` and drive the UI with `send`, `click` and `ready`. Register new suites in [app.mjs](test-desktop/app.mjs) for development and installed Ubuntu runs. Add Windows-specific checks to [windows.mjs](test-desktop/windows.mjs).
- When upgrading Cline, check [the install patch](packaging/sdk-compat.mjs) and package overrides. Run a clean installation and verify request counts, image inputs, parent and child approvals, cancellation and history on both API formats.

## Distribution defaults

For focused extension checks run `./dev node --test test/starters.test.mjs extensions/typst/test.mjs`.

Add MCP servers, skills, rules and workflows under [extensions/](extensions/README.md). Run `make -C extensions linux` or `make -C extensions windows` to inspect the standalone x64 bundle under `extensions/dist/<platform>/`. The desktop commands `npm run deb` and `npm run win` build the corresponding bundle and copy it to `dist/defaults/` before packaging.

## Packaging

The package version in `package.json` supplies the version label and installer names. Keep the lockfile in sync. A different version resets per-user app data on first launch. Always use disposable profiles for upgrade testing. The build writes to the ignored `release/` directory.

**Ubuntu x64** — After `./dev verify`, run the following to build the Debian package and exercise the installed application.

```sh
./dev npm run deb
./packaging/test-install
```

The installer test uses APT inside an Ubuntu 24.04 image, checks dynamic linking and compares the installed archive and extension defaults with staging. Playwright runs the desktop suite as the ordinary Ubuntu user without external networking. Its test-only Node binary stays outside PATH. To run just the staged application through Playwright, use `GUI_BINARY=release/linux-unpacked/cline-gui ./dev desktop-test`.

**Windows x64** — Use PowerShell on Windows with the native development prerequisites. The final command actually installs the application for your account. Use a disposable test account or VM.

```powershell
npm ci
node node_modules/electron/install.js
npm run win
./packaging/test-windows.ps1
```

The Windows test checks the installer manifest, local installation path, app version, profile reset, workflows, the offline documentation server and bundled tools, delegated tasks, jobs, file links, prompt edits, retries and PowerShell. The Windows suite covers fewer scenarios than the Linux suite.

On both platforms, `packaging/check.cjs` validates the version, compares built files with their copies inside `app.asar`, checks for unexpected files and verifies the native terminal module.

## Release process

1. Update the version in both package files, the user guide, the [validation guide](docs/validation.md) release link and the matching `docs/releases/<version>.md` notes. Run `./dev verify` and `./dev npm audit --omit=dev`. See [validation](docs/validation.md) for manual coverage.
2. Merge into `main` and wait for both jobs in [CI](.github/workflows/ci.yml) to pass on that exact commit. Branch pushes, pull requests and manual dispatches trigger CI. The Windows and Ubuntu artifacts expire after seven days.
3. Tag that commit with the package version prefixed by `v` and push the tag. The [release workflow](.github/workflows/release.yml) checks the tag and release notes, locates the successful main push build and verifies its artifacts. Use a plain version such as `v2.0.0` for a stable release. Alpha, beta and rc tags produce prereleases. It publishes the tested EXE, DEB and combined `SHA256SUMS` to GitHub Releases, downloads them and verifies the published hashes. This step requires a token with Actions read and contents write access, supplied by GitHub Actions.
4. Confirm the release workflow passed and check the release page. Packages are unsigned. Signing changes the hashes, so generate fresh checksums for any internally signed copies.

For local builds, archive the installers by version if needed. Old unpacked builds and downloaded builder tools in `.build-cache/` can be regenerated. Keep the Electron data directory separate from build output.
