# ClineGUI architecture

ClineGUI runs a local ClineCore session against OpenAI Responses or an OpenAI-compatible Chat Completions server. The desktop app supports one workspace, one active turn, one editor and one terminal. See [README.md](README.md) for usage and [validation](docs/validation.md) for release qualification.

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

The main window loads local assets with context isolation and sandboxing enabled. Node integration is disabled in the renderer. The preload bridge exposes a small command surface. Main resolves the renderer path once and uses the same canonical URL to load the page and verify the sender. It checks the calling frame and command name on each request. TypeScript checks command inputs and results at build time. Validate external data where it enters the app.

## Turn lifecycle

1. `App.svelte` submits the prompt, mode and optional session ID. Main resolves the chosen profile, credentials, folder and approvals for that turn.
2. The runtime client starts the utility process on demand with its own `CLINE_DIR` under Electron user data. The worker creates one local ClineCore instance and reuses it across turns. Model discovery runs separately in main. Both processes use Electron `net.fetch` through `shared/model-fetch.ts` so model requests follow the system proxy and PAC rules. The SDK needs a placeholder key for header-only gateways. The request guard strips its generated bearer header before transmission.
3. The worker prepares history, resolves commands and discovers MCP tools before staging any nonempty task memory for a new conversation. It clears staged data if session startup fails or is cancelled. Once the session starts, the worker records its ID and sends the prompt. Plan omits write and command tools. Cline handles tool approvals according to the developer's selection.
4. The worker forwards events for the active session. SDK 0.2.2 emits a `content_start` per text or reasoning delta. The adapter sends the first fragment immediately and batches adjacent fragments for up to 16 ms. It flushes before a tool, usage event, approval or completion.
5. The worker assigns a unique ID to each approval. The renderer answers one at a time. Stop rejects pending approvals and aborts the active session. The worker flushes events, clears pending approvals and stops the session at turn end.
6. On window close, main closes the PTY and requests worker shutdown. The worker calls `dispose()`. Main allows up to two seconds before terminating it. An unexpected exit rejects outstanding calls. The next request can start a fresh worker.

## Prompt and credential handling

`runtime/prompt.ts` builds a mode-specific orientation and includes discovered MCP names with short hints for bundled tools. Cline sends detailed schemas. The app adds current task context, loaded commands and the SDK's rules. Children receive the same safety guidance and route warnings through the parent. Text-only mode asks questions in chat.

`runtime/confidential.ts` filters recognized credential values and private key material in Chat Completions messages and Responses inputs. The native provider sends `store: false`. Settings, discovery and turn setup require HTTPS and credentials for the OpenAI host. Discovery and model requests reject redirects to avoid forwarding prompts and custom headers. The direct file executor checks common credential paths. These checks complement user approvals and do not isolate shell or MCP processes or sanitize all local history.

## Delegated work

One conversation owns the turn, transcript, approvals and Stop button. Each delegated task gets a separate SDK run with its own prompt, message history and tool progress. The parent supplies a focused task, gathers the reports and writes the answer. This keeps the renderer and IPC independent of the number of children. Separate runs share the workspace and processes, so overlapping writes can conflict.

`runtime/turn-tools.ts` builds tools after MCP discovery. It delegates registration to `runtime/delegation.ts`, which uses the SDK's `createSpawnAgentTool` explicitly because automatic registration in SDK 0.2.2 omits the desktop approval callback. `createDelegatedAgentConfigProvider` passes the active connection, model settings and hooks to the child. Each SDK child creates a gateway, so it gets its own request observer through `providerConfig.fetch`. This keeps HTTP failures and retry progress isolated and applies the profile timeout. The worker masks known credentials in failure messages before returning them to the parent. Each call binds its own progress and approval callbacks and receives the parent abort signal. The SDK can overlap independent calls in one response. Children get their assigned instructions and a fresh task memory snapshot. They can use the current mode's command, file, MCP and task tools. Questions, skill selection and further delegation remain with the parent. Text-only turns skip tool registration.

Each live delegation has its own abort controller linked to the turn signal. The inspector sends a unique cancellation token to the worker. Cancellation withdraws that child's queued approval requests. The parent receives a stopped result and siblings keep running. `shared/agents.ts` groups adjacent calls and limits tool previews to the last 32 steps. The inspector keeps these previews in memory. The parent transcript stores the task and final report. `runtime/activity.ts` formats live and reopened reports the same way. Child usage appears on the report so it never replaces the parent context gauge. Background jobs have their own lifetime.

## Task state and execution

- The worker chooses a session ID before starting ClineCore. `runtime/task-store.ts` hashes the folder and session ID into a profile directory under `cline/task-data`. Task instructions, a Markdown preview and variable values are rebuilt in the system prompt each turn, independent of compaction. `TaskMemory.svelte` and `runtime/notebook.ts` share a revision check and serialized atomic writes. Plan supports `notebook_read` and `variables_read`. Act adds `notebook_append`, `notebook_update`, `variable_set` and `variable_delete` for the parent. Subagents only read shared task memory.
- `shared/notebook.ts` indexes Markdown headings outside fenced code, edits individual section bodies and prioritizes working state and recent evidence in long notebooks. The parent after-tool hook adds a reminder on delegated results or after five qualifying tools. It reuses the next model request. The last ten previous Markdown versions live in the same atomic write as the current revision. History is accessible through `notebookHistory` and excluded from model context.
- `runtime/expansion.ts` uses the SDK before-tool hook. It resolves `{{NAME}}` placeholders in command, job and MCP string values once, before approval. The SDK keeps the original model message. Unresolved names stop execution. Task memory uses an explicit list of fields on read and write.
- `runtime/jobs.ts` owns local background processes beyond the turn. The worker streams their combined output to disk with backpressure, publishes running counts and stops job trees on task removal or normal shutdown. The renderer only requests metadata and individual pages. Restarted workers mark orphaned records as interrupted.
- The shell executor captures output before SDK truncation. An SDK after-tool hook also replaces large tool results with a preview and opaque ID. `read_output` and the viewer use the same bounded range reader. Conversation deletion removes its notes and files.
- SSH job IDs belong to the plugin process. The plugin handles SSH connections, file transfers and remote execution.

## Customization

- [extensions/Makefile](extensions/Makefile) selects Linux or Windows x64. `extensions/build.mjs` reads each server registration, compiles bundled Go servers directly into the output directory, copies instructions and writes `config.json` under `extensions/dist/<platform>/`. The [extension build](extensions/README.md) runs independently of the desktop code.
- `packaging/desktop.mjs` runs the matching Make target and copies that bundle to `dist/defaults/`. Electron Builder installs it in `resources/defaults/` outside the application archive. Workspace files cannot register commands.
- Before reading settings, `desktop/preferences.ts` compares `profile-version` with `app.getVersion()` under the single-instance lock. A missing or mismatched marker resets the fixed paths `settings.json` and `cline/`, clears Electron session storage and cache and installs the current defaults. The atomic marker is written last. This runs as the launching user on both platforms, so the Debian installer never traverses home directories as root. There is no version migration or merge.
- `runtime/coding-style.ts` registers a read-only SDK tool shared by parent and delegated turns. It discovers scoped Markdown guides on demand from the conformity skill's styles directory. Only filenames discovered there can be selected. The tool uses the existing approval and output handling paths.
- `extensions/internal/mcp` serves stdio JSON-RPC, cancellation and shutdown for both bundled servers. The Typst bridge uses the selected workspace from the main process, embedded Markdown and Typst templates and an adjacent checksum-pinned compiler. It uses rooted file operations and exclusive creation for source and PDF output. For Markdown, a fixed layout reads the source as text in an isolated temporary directory.
- The stdio plugin in `extensions/mcp/ssh/` launches the OS OpenSSH client directly with an argument vector. OpenSSH owns authentication, host verification and SSH config. The plugin handles bounded command output, named shell pipes, job IDs and SFTP over a subsystem pipe. Password mode binds a single account and destination to one registration. The plugin doubles as its own askpass helper. Stopping a local client can leave remote work running.
- The renderer loads `Customize.svelte` on demand. `shared/customization.ts` defines the server and instruction messages. `shared/servers.ts` selects global entries and overrides by the canonical workspace path. Main resolves MCP secrets in `desktop/servers.ts`. Settings updates run on a single write queue and replace only the credential slots owned by that edit. Server values are bound to their destination and kept out of the preferences returned to the renderer.
- For all servers the worker uses the SDK's in-memory MCP manager for a connection test or a task. `runtime/servers.ts` discovers tools concurrently across servers and exposes them through `localRuntime.extraTools`. Plan filters on the server's read-only hint. MCP tools require approval unless the user selects YOLO. Failed connections add an inline error. The worker disposes HTTP and unused connections at turn end. Used stdio servers persist across turns in the same conversation with the same registration. An hour of inactivity, settings changes to that server, task deletion or shutdown clears the cached process.
- `runtime/instructions.ts` starts the SDK instruction service for discovery and command resolution, then stops its watchers. Cline handles rule and skill context during the turn. The app manages Markdown under the workspace's `.cline` and the app's `CLINE_DIR`. Mutations use a separate queue, check the last-read content for conflicting edits and reject linked paths. Imported files are available for inspection.
- `runtime/instructions.ts` discovers top-level Markdown commands under workspace `.claude/commands` as read-only workflows. It uses Cline's workflow parser and gives native commands priority. Front matter can describe a command but cannot select a model or grant tools. Shell snippets remain text.
- `shared/commands.ts` parses the leading command for the picker and the worker. The UI sends the original user prompt. On each turn the worker reads the retained SDK history, identifies explicit commands and successful skill tool calls, and puts the current instructions for enabled skills and the latest workflow in the system prompt. The model can compact the rest of the conversation independently. Rules and the MCP catalog are rebuilt through the usual session startup.

## Interactive turns and context

- `runtime/sleep.ts` registers a sequential SDK tool for turns with tools enabled. It waits on one abortable Node timer, reports the wake time through the tool progress channel and returns the duration to the same turn. Stop and shutdown abort the timer through the SDK signal. No separate process, scheduled task or model request runs during the wait.

- The SDK's `askQuestion` executor and approval callback use separate request IDs and share a renderer queue. Answers go to the waiting executor. Stop and shutdown release both kinds of pending request. The main prompt remains a draft.
- `activity.ts` batches tool updates by call ID for up to 40 ms. The worker and renderer limit pending live output to 32,768 characters per tool. Completion replaces the live view with the SDK result and records duration. Multiple simultaneous tools can report progress independently.
- `shared/advanced.ts` validates optional profile settings before persistence and runtime use. The worker passes model metadata, reasoning and compaction options to Cline. The request observer combines a per-request timeout with the SDK abort signal.
- `shared/usage.ts` records the latest model request and adds per-call metrics to task totals. History reconstructs them from SDK display messages. Compaction notices update chat. The worker passes the saved compaction state alongside the original messages when resuming so the model can use the compacted context while the user retains full history.
- `runtime/conversation.ts` identifies editable prompts by their original SDK message index, including when display rows contain tool results or notices. Before a replacement it checks the workspace, index and previous prompt. The worker starts the same session with only the preceding messages, recomputes usage and rebuilds commands without the old summary. The renderer waits for session startup before removing the later rows. This changes chat history only.

## Failure handling

- Cline owns model request retries. The fetch observer in `src/runtime/requests.ts` reports HTTP and connection failures. The worker also listens for SDK notices and gateway retry logs for stream interruptions. Check these signals and the request counts in the desktop suite on every SDK upgrade. A second retry loop around `core.send` could repeat completed tool calls.
- `App.svelte` updates a single chat row across attempts. A successful response, cancellation or terminal failure settles that row. The terminal failure comes from the turn result so an SDK error event cannot add a second copy. `Thread.svelte` renders errors with the same expandable control as tools. It treats error text as plain text. A separate stream index keeps deltas on the answer if a local operation fails during generation.
- The latest failed request offers **Retry**. Before session startup the renderer resends the original prompt. After startup, including on a reopened task, it sends `continue` with the saved context. Both paths preserve a new draft. Unrelated local errors leave Retry available until the next turn.
- Chat errors mask known key and header values before display. The worker handles live errors and main masks saved credentials on history reads. This does not sanitize the SDK's own files or user-provided tool output.
- Model discovery uses a separate GET outside Cline. Main returns retry hints on transient failures. The picker cancels scheduled retries on edits, refresh and unmount. The three-retry limit and transient HTTP statuses live in `src/shared/retry.ts`.

## UI ownership

- `App.svelte` coordinates selected workspace, task, draft, editor, terminal and a single popup state. `Popup.svelte` provides the modal lifecycle, title, optional toolbar and dismissal for all dialogs. A hidden editor or terminal stays mounted to preserve its session. Only the agent inspector shares the chat row. `Notifications.svelte` handles local events and `ChatIssue.svelte` shows request failures and recovery inline. `TaskHistory.svelte` owns filtering and focus. `FileBrowser.svelte` owns directory navigation. Older async results cannot replace a newer listing.
- `Composer.svelte` owns prompt input and mode controls. `Thread.svelte` appends streaming text without replacing the selected text node, then sanitizes rendered Markdown. Scrolling up or selecting text pauses following. `ToolApproval.svelte` keeps decisions visible while the input scrolls.
- `ui/markdown.ts` sanitizes completed replies and subagent reports in a detached fragment. It replaces workspace links with `FileLink.svelte` buttons and strips other destinations. On activation, the main process reparses the destination, resolves the real path inside the current workspace and checks the target before using the system opener for directories and supported images. Text destinations reuse the editor and its unsaved-change prompt.
- `Settings.svelte` edits a draft. `ModelPicker.svelte` debounces discovery and discards stale responses. Picking a model changes only the targeted field.
- Both Files and chat use `PdfPreview.svelte` inside the shared popup. Main checks the workspace path, regular file type, 32 MiB limit and PDF header. The renderer passes a temporary blob URL to Chromium's PDF viewer and revokes it on close. The text editor remains mounted.
- `Editor.svelte` and `Terminal.svelte` load on demand. Reopening the editor refreshes clean buffers when their source has changed and preserves unsaved drafts. `languages.ts` loads with the editor. CodeMirror compartments switch syntax, word wrapping and theme without discarding history. Global CSS lives in `src/ui/styles/` and loads in the order specified in `main.ts`.

## Data and concurrency

- **Preferences.** The app stores `settings.json` in Electron user data. Settings and folder updates share one write queue. Saved profile values contain key and header presence flags. When supported, Electron safeStorage encrypts separate secret values. Otherwise they live in memory until exit. A changed endpoint requires fresh credentials or explicit removal.
- **History.** ClineCore owns persistent sessions. The UI lists up to 500 recent SDK sessions before workspace filtering. Treat the working tree, chat history and terminal output as sensitive.
- **Editor.** Resolve real paths under the chosen folder and accept regular UTF-8 files up to 3 MiB. Serialize local saves. Compare the live CodeMirror document with the saved snapshot to detect edits during a write.
- **Saving.** `shared/atomic-write.ts` stages settings, editor saves and replacements of managed Markdown files beside their destination. After flushing, editor and Markdown saves check for external edits and preserve Unix permission bits. A successful rename replaces the directory entry. This requires directory write access and can break hard links. Another writer can still race the final check and rename. New instruction files use exclusive creation.
- **Terminal.** Dismissing the terminal dialog keeps the PTY alive. Ending the shell, switching workspaces or quitting tears it down. The shell and SDK tools inherit the developer's OS permissions.

## Changing the code

Add an IPC operation to `Commands`, implement its handler in main and call it through the typed renderer bridge. For SDK work, add its private payload in `shared/runtime.ts` and route it in the worker. Keep the SDK and Node imports out of the renderer. Read the [local SDK skill](.agents/skills/cline-sdk/SKILL.md) before changing SDK integration.

Put deterministic module tests in `test/`. Add Electron scenarios to the relevant feature module under `test-desktop/`. The `desktop()` helper in `fixture.mjs` starts each scenario with its own profile, Git repository and model server. Stage the next tool or stream through `server` and exercise the UI with `send`, `click` and `ready`. Use `{ fresh: true }` to start without a configured connection. Register new modules in `app.mjs` so both the development build and the installed Debian package run them. Run `./dev verify` before delivery.

## Packaging and release

Electron bundles Chromium and Node. Ubuntu installation uses APT with sudo. Windows uses a per-user NSIS installer with an asInvoker manifest. Ordinary application use runs as the developer.

Vite builds the renderer. `packaging/desktop.mjs` bundles main, preload and worker with esbuild. Electron Builder packages these with the SDK and native PTY. `packaging/check.cjs` verifies staged contents. CI tests both installed packages. A version tag publishes the matching tested artifacts from main. See [packaging](CONTRIBUTING.md#packaging) and [release validation](docs/validation.md).

The pinned SDK imports the old default export from simple-git. `packaging/sdk-compat.mjs` changes this one import at install time and fails if the pinned import changes. Revisit this patch and the npm dependency overrides on the next SDK upgrade. A clean install, production audit and packaged runtime tests cover this boundary.
