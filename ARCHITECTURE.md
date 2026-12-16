# ClineGUI architecture

ClineGUI runs a local ClineCore session against a developer-configured OpenAI-compatible Chat Completions server. The desktop app supports one workspace, one active turn, one editor and one terminal. See [README.md](README.md) for usage and [ROADMAP.md](ROADMAP.md) for release qualification.

## Process boundaries

```text
Svelte renderer  <-- contextBridge -->  preload  <-- Electron IPC -->  main
                                                                       |
                                         utility process (ClineCore) <-+
```

| Location                                       | Responsibility                                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/shared/api.ts`                            | Renderer commands as input/result pairs, UI events and the preload interface        |
| `src/shared/runtime.ts`                        | Private worker requests, including resolved credentials for a turn                  |
| `src/shared/profiles.ts`                       | Initial preferences and Plan/Act model selection shared across processes            |
| `src/desktop/main.ts`                          | BrowserWindow, native dialogs, IPC sender checks and command routing                |
| `src/desktop/preload.ts`                       | Context-isolated bridge for commands, activity events and terminal output           |
| `src/desktop/runtime-client.ts`                | Lazy utility process startup, request IDs, pending replies, exit and shutdown       |
| `src/desktop/preferences.ts`, `connections.ts` | Local settings, keyring handling, header validation and model discovery             |
| `src/desktop/workspace.ts`, `terminal.ts`      | File browser, text editor I/O and interactive node-pty shell                        |
| `src/runtime/worker.ts`                        | ClineCore lifecycle, session history, approval callbacks, cancellation and dispatch |
| `src/runtime/turn-config.ts`, `activity.ts`    | SDK configuration, tool selection, streamed events and saved display messages       |

The main window loads local assets with context isolation and sandboxing enabled. Node integration is disabled in the renderer. The preload bridge exposes a small command surface. Main verifies the calling frame, page URL and command name. TypeScript checks command inputs and results at build time. Validate external data where it enters the app.

## Turn lifecycle

1. `App.svelte` submits the prompt, mode and optional session ID. Main resolves the chosen profile, credentials, folder and approvals for that turn.
2. The runtime client starts the utility process on demand with its own `CLINE_DIR` under Electron user data. The worker creates one local ClineCore instance and reuses it across turns. Model discovery runs separately in main.
3. The worker reads prior messages when resuming, starts the session, records its ID and sends the prompt. Plan omits write and command tools. Cline handles tool approvals according to the developer's selection.
4. The worker forwards events for the active session. SDK 0.2.2 emits a `content_start` per text or reasoning delta. The adapter sends the first fragment immediately and batches adjacent fragments for up to 16 ms. It flushes before a tool, usage event, approval or completion.
5. The worker assigns a unique ID to each approval. The renderer answers one at a time. Stop rejects pending approvals and aborts the active session. The worker flushes events, clears pending approvals and stops the session at turn end.
6. On window close, main closes the PTY and requests worker shutdown. The worker calls `dispose()`. Main allows up to two seconds before terminating it. An unexpected exit rejects outstanding calls. The next request can start a fresh worker.

## Customization

- Once per profile, starting with RC2, `desktop/starters.ts` creates the global Markdown examples using exclusive writes and adds missing built-in server entries. The settings file records `startersInstalled` alongside the saved values and encrypted keys. This marker survives settings changes so deleted starters stay deleted. Existing files, linked paths and servers with matching names take precedence.
- `runtime/builtins.ts` creates one paired MCP client and server per enabled built-in using the MCP SDK's in-memory transport. The project map reads directory names and checks for common build and test paths. Git uses a fixed argument list scoped to the current folder. Both return bounded text and require the same approval as other MCP tools. Repository changes and recovery remain under the developer's control through Git.

- The renderer loads `Customize.svelte` on demand. `shared/customization.ts` defines the server and instruction messages. `shared/servers.ts` selects global entries and overrides by the canonical workspace path. Main resolves MCP secrets in `desktop/servers.ts`. Settings updates run on a single write queue and replace only the credential slots owned by that edit. Server values are bound to their destination and kept out of the preferences returned to the renderer.
- For external servers the worker uses the SDK's in-memory MCP manager for a connection test or a single turn. `runtime/servers.ts` discovers tools concurrently across servers and exposes them through `localRuntime.extraTools`. Plan filters on the server's read-only hint. The normal read preset only auto-approves built-in file reads and searches. Failed connections add an inline error. The worker disposes the manager at turn end.
- `runtime/instructions.ts` starts the SDK instruction service for discovery and command resolution, then stops its watchers. Cline handles rule and skill context during the turn. The app manages Markdown under the workspace's `.cline` and the app's `CLINE_DIR`. Mutations use a separate queue, check the last-read content for conflicting edits and reject linked paths. Imported files are available for inspection.

- `shared/commands.ts` parses the leading command for the picker and the worker. The UI sends the original user prompt. On each turn the worker reads the retained SDK history, identifies explicit commands and successful skill tool calls, and puts the current instructions for enabled skills and the latest workflow in the system prompt. The model can compact the rest of the conversation independently. Rules and the MCP catalog are rebuilt through the usual session startup.

## Interactive turns and context

- The SDK's `askQuestion` executor and approval callback use separate request IDs and share a renderer queue. Answers go to the waiting executor. Stop and shutdown release both kinds of pending request. The main prompt remains a draft.
- `activity.ts` batches tool updates by call ID for up to 40 ms. Both ends bound pending live output to 32,768 characters per tool. Completion replaces the live view with the SDK result and records duration. Multiple simultaneous tools can report progress independently.
- `shared/advanced.ts` validates optional profile settings before persistence and runtime use. The worker passes model metadata, reasoning and compaction options to Cline. The request observer combines a per-request timeout with the SDK abort signal.
- `shared/usage.ts` records the latest model request and adds per-call metrics to task totals. History reconstructs them from SDK display messages. Compaction notices update chat. The worker passes the saved compaction state alongside the original messages when resuming so the model can use the compacted context while the user retains full history.
- `runtime/conversation.ts` identifies editable prompts by their original SDK message index, including when display rows contain tool results or notices. Before a replacement it checks the workspace, index and previous prompt. The worker starts the same session with only the preceding messages, recomputes usage and rebuilds commands without the old summary. The renderer waits for session startup before removing the later rows. This changes chat history only.

## Failure handling

- Cline owns model request retries. The fetch observer in `src/runtime/requests.ts` reports HTTP and connection failures. The worker also listens for SDK notices and gateway retry logs for stream interruptions. Check these signals and the request counts in the desktop suite on every SDK upgrade. A second retry loop around `core.send` could repeat completed tool calls.
- `App.svelte` updates a single chat row across attempts. A successful response, cancellation or terminal failure settles that row. The terminal failure comes from the turn result so an SDK error event cannot add a second copy. `Thread.svelte` renders errors with the same expandable control as tools. It treats error text as plain text. A separate stream index keeps deltas on the answer if a local operation fails during generation.
- The latest failed request offers **Retry**. Before session startup the renderer resends the original prompt. After startup, including on a reopened task, it sends `continue` with the saved context. Both paths preserve a new draft.
- Chat errors mask known key and header values before display. The worker handles live errors and main masks saved credentials on history reads. This does not sanitize the SDK's own files or user-provided tool output.
- Model discovery uses a separate GET outside Cline. Main returns retry hints on transient failures. The picker cancels scheduled retries on edits, refresh and unmount. The three-retry limit and transient HTTP statuses live in `src/shared/retry.ts`.

## UI ownership

- `App.svelte` coordinates selected workspace, task, draft, editor, terminal and dialogs. `TaskHistory.svelte` owns filtering and focus. `FileBrowser.svelte` owns directory navigation. Older async results cannot replace a newer listing.
- `Composer.svelte` owns prompt input and mode controls. `Thread.svelte` appends streaming text without replacing the selected text node, then sanitizes rendered Markdown. Scrolling up or selecting text pauses following. `ToolApproval.svelte` keeps decisions visible while the input scrolls.
- `Settings.svelte` edits a draft. `ModelPicker.svelte` debounces discovery and discards stale responses. Picking a model changes only the targeted field.
- `Editor.svelte` and `Terminal.svelte` load on demand. `languages.ts` loads with the editor. CodeMirror compartments switch syntax, word wrapping and theme without discarding history. Global CSS lives in `src/ui/styles/` and loads in the order specified in `main.ts`.

## Data and concurrency

- **Preferences.** The app stores `settings.json` in Electron user data. Settings and folder updates share one write queue and replace the file through a temporary file. Saved profile values contain key and header presence flags. When supported, Electron safeStorage encrypts separate secret values. Otherwise they live in memory until exit. A changed endpoint requires fresh credentials or explicit removal.
- **History.** ClineCore owns persistent sessions. The UI lists up to 500 recent SDK sessions before workspace filtering. Treat the working tree, chat history and terminal output as sensitive.
- **Editor.** Resolve real paths under the chosen folder and accept regular UTF-8 files up to 3 MiB. Compare the on-disk contents with the original on each save and serialize local saves. Compare the live CodeMirror document with the saved snapshot to detect edits during a write. External processes can still change a file between the comparison and the write.
- **Terminal.** Hiding the panel keeps the PTY alive. Ending the shell, switching workspaces or quitting tears it down. The shell and SDK tools inherit the developer's OS permissions.

## Changing the code

Add an IPC operation to `Commands`, implement its handler in main and call it through the typed renderer bridge. For SDK work, add its private payload in `shared/runtime.ts` and route it in the worker. Keep the SDK and Node imports out of the renderer. Read the [local SDK skill](.agents/skills/cline-sdk/SKILL.md) before changing SDK integration.

Put deterministic module tests in `test/`. Add Electron scenarios to the relevant feature module under `test-desktop/`. The `desktop()` helper in `fixture.mjs` starts each scenario with its own profile, Git repository and model server. Stage the next tool or stream through `server` and exercise the UI with `send`, `click` and `ready`. Use `{ fresh: true }` to start without a configured connection. Register new modules in `app.mjs` so both the development build and the installed Debian package run them. Run `./dev verify` before delivery.

## Delivery decisions

Electron bundles Chromium and Node for Windows 11 and Ubuntu Desktop x64. The Ubuntu Debian package gives Chromium a stable installation path for sandbox configuration. An earlier unpacked launch on Ubuntu 26.04.1 had no usable sandbox. Ubuntu installation uses APT with sudo. Windows offers a per-user NSIS installer and a self-extracting portable EXE. Both request asInvoker privileges. Ordinary application use runs as the developer.

The portable launcher sets `PORTABLE_EXECUTABLE_DIR`. Before Electron becomes ready, main points the profile and session data at `ClineGUI-Data` beside the launcher. The runtime receives the portable flag and its usual profile-specific `CLINE_DIR`. SDK 0.2.2 stores absolute transcript paths. On portable startup, `runtime/portable.ts` corrects those entries in the SDK index for the current location. Workspace paths remain unchanged. Recheck this mapping against the SDK schema when upgrading.

Vite builds the renderer first. `packaging/desktop.mjs` bundles main, preload and worker with esbuild. Electron Builder packages these with the SDK and native PTY. `packaging/check.cjs` verifies staged contents. `packaging/test-install` exercises the installed Debian package on Ubuntu 24.04 in Docker. See [the packaging instructions](README.md#packaging) and [release qualification targets](ROADMAP.md#delivery-and-performance).

The pinned SDK imports the old default export from simple-git. `packaging/sdk-compat.mjs` changes this one import at install time and fails if the pinned import changes. Revisit this patch and the npm dependency overrides on the next SDK upgrade. A clean install, production audit and packaged runtime tests cover this boundary.
