# ClineGUI

Release candidate **1.0.0-rc.3** for Windows 11 and Ubuntu Desktop x64. ClineGUI runs the Cline SDK locally and connects to an OpenAI-compatible Chat Completions server of your choice. See the [architecture guide](ARCHITECTURE.md) for the current design and the [release review](ROADMAP.md) for pilot checks and known limits.

## Install the release candidate

These builds are unsigned. Extract the CI artifact and compare its SHA-256 digest with the accompanying `SHA256SUMS`. For pilot deployments, back up your previous user data and workspace first. Compatibility with preview builds is not guaranteed.

| Platform                | Launch                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Ubuntu Desktop x64      | Install with `sudo apt install ./cline-gui_1.0.0-rc.3_amd64.deb`. Run `cline-gui` as your normal user.                                |
| Windows 11 x64          | Run `ClineGUI-1.0.0-rc.3-win-x64.exe` as your normal user. The installer targets your local user profile. Launch ClineGUI from Start. |
| Windows 11 x64 portable | Put `ClineGUI-1.0.0-rc.3-win-x64-portable.exe` in a writable folder and double-click it. No installation or elevation is required.    |

Run the commands from the extracted download folder. All builds run as the signed-in developer. Git and ripgrep are Debian dependencies. On Windows, install the workspace tools you use and make them available on PATH. The app version appears beside the logo in the sidebar.

### Windows portable

The single EXE unpacks its runtime into a temporary directory on each launch. Allow space for that copy. The first launch creates `ClineGUI-Data` beside the EXE with a separate profile, chat history and global customizations. For an update, close the app and replace only the EXE. To move it, close the app and move both the EXE and the data folder together. Distribute only the EXE to other developers.

Windows protects saved credentials for the current account. You may need to re-enter API keys and private header values on a different PC or account. Workspace folders, tools and workspace-specific settings still use their original paths. Keep the data folder private.

## Connect and work

1. Open **Settings** and enter a base URL including the API prefix (for example `http://localhost:8000/v1`), an optional API key and any required custom headers. After you pause typing, ClineGUI requests `GET <base URL>/models`. Focus the Act or Plan field and choose a discovered model, or enter its ID manually. Refresh retries discovery. Custom headers apply to both discovery and chat. An explicit Authorization header overrides the generated bearer header. The server must support streaming and tool calling. For keyless servers the SDK receives a placeholder credential.
2. Choose **Open folder** and start a task. **Plan** omits edit and shell tools. **Act** can change files and run commands. By default file reads and searches are approved automatically. Review other calls inline or change the approval setting. YOLO runs the exposed tools without asking. These tools run with your OS permissions.
3. **Files** opens a text editor. Use Ctrl+S to save. Add selected text or a file path to the prompt with the editor toolbar. The terminal button opens an interactive shell. **Add output to chat** inserts the active terminal buffer, including up to 4,000 retained scrollback lines. When text is selected, **Add selection** inserts just that selection. Review the draft for secrets before sending. Hiding the terminal keeps the session alive. Its close button ends the shell.
4. Search **History** for the selected folder to resume a task. Ctrl+N starts a new task, Ctrl+K focuses search, Ctrl+, opens settings and Esc requests cancellation. A command that has already run may have changed the workspace.

To revise a prompt, click the pencil beside your message, edit it and choose **Resend** (Enter). This replaces the message and everything after it in the same conversation. Earlier turns remain available. **Previous changes to files and commands already run stay in effect.** Use **Cancel** (Esc) to leave the conversation intact. Your unsent draft returns either way.

Installed builds store settings and SDK history in the per-user Electron data directory. API keys and custom header values are encrypted with Electron safeStorage when an OS-backed service is available. Otherwise these values last for the current launch. Re-enter them after restarting. Treat transcripts and command output as sensitive. The application does not read a project .env file for connection settings.

The prompt expands as you type. Shift+Enter adds a line. Scroll up or select text during a reply to stop following it. The chat scrollbar hides while following a live reply and reappears when you scroll up. Use the down arrow to jump to the latest response. Long approval requests scroll independently so the decision buttons stay visible. Markdown is formatted after streaming ends and any selection in the answer is cleared.

## Git and recovery

Use the integrated terminal for version control. A chat conversation records the discussion and tool results. Reopening or deleting one does not roll back files. Save or commit important work before an editing task. Inspect changes with `git status --short`, `git diff` and `git diff --cached`. Review new files separately. The bundled Git MCP server can read status and patches for the model. In Act the model can also propose shell commands that modify the repository.

## Editor

Select a file under **Files**. The editor detects syntax for common source files, scripts, markup and configuration. Use the language selector to override detection without changing the file. The toolbar provides word wrap and find and replace (Ctrl+F). Click the cursor position to jump to a line. Ctrl+S saves edits and warns if the file changed on disk.

## Global starter configuration

The first launch on a new profile or an upgrade from before RC2 adds seven enabled examples to the current user's global library. They work across folders. Existing files and same-name global servers take precedence. Edit, disable, move or remove examples in **Customize** (Ctrl+.). Removed examples stay removed on subsequent launches.

| Entry                       | Purpose                                                                                        | Try it                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| MCP · `project-map`         | Summarizes top-level paths and common build and test markers one level down.                   | “Map the workspace and identify how to run tests.”                   |
| MCP · `git-changes`         | Reads Git status and staged or unstaged patches for the selected folder. Requires Git on PATH. | “Review only the staged changes.”                                    |
| Rule · `engineering`        | Encourages focused edits, preserving unrelated work and reporting checks.                      | Adapt it to your team's coding conventions.                          |
| Skill · `trace-code`        | Follows an input from its entry point to its effects.                                          | `/skill trace-code How is a configuration file loaded?`              |
| Skill · `debug-failure`     | Isolates a reproducible failure and checks a fix.                                              | `/skill debug-failure Why does the import test fail on empty input?` |
| Skill · `test-design`       | Identifies gaps in existing tests.                                                             | `/skill test-design Cover invalid dates in the parser.`              |
| Workflow · `review-changes` | Checks local changes and reports findings by impact.                                           | `/workflow review-changes Focus on backward compatibility.`          |

Both built-in MCP servers run inside the application without a network listener or extra account. A connection test checks tool discovery. The Git tool checks the repository when invoked. Tool results, including paths and patches, can be sent to the configured model. Project maps are shallow and output is capped at 12,000 characters per built-in call. Use narrower file reads for missing details. To recreate a removed server choose **Add server → Transport → Built into ClineGUI** and select its implementation.

## Customize Cline

Open **Customize** in the sidebar or press **Ctrl+.** between turns. Changes take effect on the next prompt.

- **MCP servers** connects tools to the current workspace or to all workspaces. Select the scope when creating or editing a server. An entry for the current folder overrides a global entry of the same name, even if the workspace entry is disabled. Server settings stay in your local profile. Opening a repository never imports MCP servers into this list. Choose a local executable (stdio), Streamable HTTP or SSE. Enter one argument per line for local commands. Use **Test connection** to start the process or contact the endpoint and inspect its tools. Save, edit, disable or remove a server from the list. Local commands run as your user and require their own dependencies. Keep secrets in environment values or headers. These use the same storage as API keys. URLs and arguments are stored as plain text. After changing a destination, re-enter protected values.
- **Rules** adds project conventions to Cline's context. Try a rule named `tests` with the text “Run the relevant unit tests after changing code.”
- **Skills** stores task-specific guidance. Give each skill a description of when to use it and put the steps below the Markdown front matter.
- **Workflows** stores repeatable prompts. For example, save a `review` workflow asking Cline to summarize changes and highlight missing tests. Start a prompt with `/review` followed by any additional context. Click a skill or workflow command to insert it before the current draft. Review the draft and send it when ready.

Type `/` at the start of the prompt or use the slash button. Type `/skill` or `/workflow` and part of the name to filter commands. Use the arrow keys to select, Enter or Tab to insert, and Esc to dismiss. For example, `/workflow review focus on database changes` loads the review instructions and supplies the focus for this request. You can also use `/review`.

After context compaction or reopening a conversation, the next turn reloads the enabled rules, previously invoked skills and latest workflow from disk. MCP tools are discovered again for the selected folder. Start a new task to clear the task-specific instructions. Old chat messages may still contain previous instructions or results.

Plan exposes MCP tools that the server marks as read-only. Act exposes all listed tools. MCP calls require review unless YOLO is selected. Text-only profiles skip these servers. A failed connection appears in chat and the remaining tools stay available.

Choose **Workspace** to share Markdown files in `.cline/rules/<name>.md`, `.cline/skills/<name>/SKILL.md` or `.cline/workflows/<name>.md`. **Global** uses the equivalent folders under `cline` in ClineGUI's per-user data directory. Open an entry to edit, change scope, enable, disable or delete its Markdown file. Changing scope moves the file when saved. Move a skill with supporting files as a complete folder using your file manager. Disabling writes `disabled: true` in the front matter. The app leaves supporting files in place. Instructions discovered in other locations, such as `AGENTS.md`, open read-only. Refresh the list after editing files externally.

## Questions and tool output

When Cline asks a question, choose an answer or write your own in the question card and press Enter. Your prompt draft stays separate. **Stop** cancels the turn. Tools that publish live progress, including shell commands, show it in chat. The live view keeps the latest 32,768 characters. When execution finishes, expand the result to inspect the output returned by Cline. The tool row shows elapsed time.

## Model settings and context

Expand **Advanced model settings** in a connection profile. Plan and Act share these overrides. Leave values blank for SDK defaults. You can adjust temperature, context and output limits, reasoning, tool calling, iteration and mistake limits, and the chat request timeout. The timeout applies to each chat request, including streaming. Waiting for a user answer or an approved command is separate. Reasoning options depend on the model and the server. A thinking budget may be ignored by the OpenAI-compatible provider. **Text only** disables tool calling, including interactive questions.

Click the gauge in the status bar for the latest model call and task totals. The context percentage compares the last reported input tokens with the configured window. Set the window to the actual model limit. Missing usage data is shown as a dash. Reopened tasks use metrics persisted by Cline, which may omit reasoning or pricing.

Cline can compact long conversations automatically. **Basic** trims context locally. **Agentic** asks a model to summarize older messages and can use a separate summary model ID on the same connection. Its context window inherits the profile value unless overridden. Set this limit for private models so Cline can budget the summary request. Chat shows compaction progress, and the gauge shows the last compaction time. Reopening the task keeps the original transcript.

## When a request fails

Expand an error in the conversation to read the details. For a connection failure, rate limit or temporary server error, the same block shows retry progress and the final outcome. The usual request delays are 2, 4 and 8 seconds. A server retry hint can change the wait. **Stop** cancels the turn, including a pending retry. Model discovery shows its own retry progress in Settings.

If retries run out or a connection breaks after partial output, check the last response and any completed tool calls. Click **Retry** on the latest failed request. This sends **continue** in the same conversation. If the task failed before starting, **Retry** sends the original prompt instead. A draft you typed while waiting is preserved. Correct authentication or configuration errors in Settings before trying again. ClineGUI never automatically resubmits an entire turn, a local edit or a command.

## Development

The Linux wrapper uses Docker with Node 24, Git, the PTY toolchain and a virtual display. From the repository root, install once and then run the checks.

```sh
./dev npm ci
./dev node node_modules/electron/install.js
./dev verify
```

| Command                | Scope                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `./dev verify`         | Formatting, Svelte and TypeScript diagnostics, unit and integration tests, production build and Electron workflow |
| `./dev npm run format` | Format project sources, tests, configuration and Markdown                                                         |
| `./dev npm run check`  | Type checks and Svelte diagnostics, including unused code and indexed reads                                       |
| `./dev npm test`       | Exercise workspace I/O, connections, SDK events, turn configuration, the SDK and the actual renderer build        |
| `./dev desktop-test`   | Rebuild and run Electron under Playwright. Set `CAPTURE=1` to save screenshots in `release/`.                     |
| `./dev npm run build`  | Rebuild the renderer, main process, preload and utility process into `dist/`                                      |

Each desktop scenario has its own Electron profile, temporary repository and model server. For a focused run on the current build, use `./dev desktop-test conversation` or `./dev desktop-test retries`. Other suites are `controls`, `workspace`, `customization` and `scrolling`. Run `./dev npm run build` first after changing the application.

The Docker verification and desktop runs disable external networking inside the test container. They use a loopback model server, a disposable Git repository and a stubbed folder picker. Playwright disables Chromium sandboxing in its test launcher. Test ordinary sandboxed startup separately.

For an optional live check, run `./dev live-test` after building. It uses `URI` (an HTTPS API base URL), `MODEL` and `OPENROUTER_API_KEY` from the ignored local `.env`. The driver fills the settings form in a disposable profile and makes a billable text-only request using a synthetic workspace. Use `./dev live-test code` for a billable multi-request coding test with a disposable Python fixture and the bundled debugging skill. The driver approves only the expected edit and test command. CI runs neither live test.

For native development use Node 24, npm, Git and a native build toolchain for node-pty. Run `npm ci`, `node node_modules/electron/install.js` and `npm start` in a desktop session. Run `npm run verify` with a display available. Keep platform-specific installations of `node_modules` separate.

## Packaging

Build the Linux package with `./dev npm run deb`. Exercise its staged application with `GUI_BINARY=release/linux-unpacked/cline-gui ./dev desktop-test`. On Windows use `npm ci`, then `npm run win` for the installer or `npm run win:portable` for the single-file launcher. The per-user NSIS installer and the Debian package are generated in `release/`. The Windows runner installs the package, checks the launch privilege manifest and exercises a local conversation and PowerShell. Use a standard Windows 11 account to confirm enterprise trust and signing behavior before rollout.

To verify the installed package on Ubuntu 24.04, run `./packaging/test-install` after building the Debian package with the Docker wrapper. This installs the package inside a disposable image, checks dynamic linking and compares the installed archive with staging. Playwright then runs the desktop workflow as an ordinary user with external networking disabled. The driver receives a separate Node binary outside PATH.

The packaging check validates the version, compares every built file with its copy inside `app.asar`, checks for unexpected files and verifies the native terminal module. Regenerate checksums after packaging with `(cd release && sha256sum *.deb *.exe > SHA256SUMS && sha256sum -c SHA256SUMS)`. The SDK skill is in [.agents/skills/cline-sdk](.agents/skills/cline-sdk/SKILL.md).

## Continuous integration

[GitHub Actions](.github/workflows/ci.yml) runs on pushes and pull requests and supports manual runs. The Ubuntu job runs the full verification suite, builds the Debian package and tests the installed application. Windows runners test the per-user installer and the portable EXE separately. The portable test moves the app with its data and resumes a conversation. All jobs upload unsigned x64 artifacts with checksums for seven days. The desktop tests use loopback fixtures for the model and MCP server and require no API credentials.

## Before production

- Test on clean Windows and Ubuntu machines, including install, ordinary-user sandboxed launch, terminal, keyring, upgrade and removal. Verify the company endpoint. Git and ripgrep are Debian dependencies. On Windows workspace tools must be available on PATH.
- Audit production dependencies with `./dev npm audit --omit=dev`. Review build-time dependency advisories separately, review licenses and sign the distribution packages.
- Follow the [release review](ROADMAP.md) to check the daily coding workflow and record pilot results.
