# ClineGUI architecture

ClineGUI runs one workspace, one interactive terminal and one foreground model turn at a time. A turn can delegate concurrent assignments. Background jobs can outlive a turn. The SDK owns conversation history and model execution. ClineGUI owns the desktop, local policy, task memory and job output.

See the [v2.5.0 review](docs/architecture-review.md) for risks and proposed changes, the [user guide](README.md) for controls and the [development guide](CONTRIBUTING.md) for builds.

## Process boundaries

```text
Svelte renderer ── contextBridge ── preload ── Electron IPC ── main
                                                              ├── files, settings, model discovery
                                                              ├── interactive terminal (node-pty)
                                                              └── utility process
                                                                   ├── ClineCore → model endpoint
                                                                   ├── tool commands and jobs
                                                                   └── MCP clients → local or remote servers
```

| Owner                                           | Contract and responsibilities                                                                                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Renderer](src/ui/App.svelte)                   | Coordinates workspace, task, approvals and one popup. [Thread](src/ui/Thread.svelte) renders messages. A hidden editor or terminal stays mounted.                                       |
| [Preload](src/desktop/preload.ts)               | Exposes a command call plus activity and terminal subscriptions. [Commands](src/shared/api.ts) pairs each input and result at compile time.                                             |
| [Main](src/desktop/main.ts)                     | Loads local assets in a sandboxed renderer with context isolation and Node integration disabled. Checks the main frame, page URL and command name. Individual handlers validate inputs. |
| [Runtime client](src/desktop/runtime-client.ts) | Starts one worker on demand, matches replies by ID and rejects pending requests on exit. [Private messages](src/shared/runtime.ts) carry resolved credentials to the worker.            |
| [Worker](src/runtime/worker.ts)                 | Reuses a local ClineCore instance. Handles turns, approvals, cancellation, history and task operations. The next request can start a new worker after a crash.                          |

The renderer sandbox applies to the UI. Commands, local servers and the terminal run with the user's OS permissions. The interactive terminal has its own environment and working directory. The worker sets `CLINE_DIR` under Electron user data and prepends `defaults/cli` to its own PATH. Jobs and model commands inherit it.

## Turn lifecycle

1. **Start.** Main adds the selected connection, canonical workspace, approval preference and enabled server registrations to the user request. [Turn configuration](src/runtime/turn-config.ts) selects the Plan or Act model and translates advanced settings into SDK options.
2. **Restore.** [Conversation handling](src/runtime/conversation.ts) reads SDK messages and compaction state. Editing checks the folder, source index and original prompt. It keeps only earlier messages, recalculates usage and drops the old summary. File changes and earlier command effects remain.
3. **Prepare.** The worker resolves instructions and MCP tools, then stages any new draft memory. Once the SDK session starts, the worker sends the session ID to the renderer and submits the prompt. A failed or cancelled start attempts to clear staged memory.
4. **Stream.** [Activity](src/runtime/activity.ts) adapts SDK agent events into UI rows. It sends the first text fragment immediately and batches adjacent fragments for up to 16 ms. Tool updates batch for up to 40 ms with 32,768 characters of live output per call. Saved rows are reconstructed from SDK messages.
5. **Interact.** Questions and approvals have separate worker maps keyed by request ID. The renderer queues them together. Stop rejects waiting requests, signals cancellation and calls SDK abort once a session is active. During startup, cancellation also relies on checks between awaited operations.
6. **Finish.** The worker aborts remaining child controllers, flushes activity, stops the session and releases turn connections. On normal app exit, main closes the PTY and requests worker shutdown. The worker asks jobs and cached servers to stop and disposes ClineCore. Main allows two seconds before terminating the worker.

### Tools and delegation

- [Turn tools](src/runtime/turn-tools.ts) combine SDK tools, local tools and discovered MCP tools. Plan hides built-in writes and commands. Text-only mode skips tools. [Task variables](src/runtime/expansion.ts) expand once in command, job and MCP string values before approval. Unknown names stop the call.
- [Delegation](src/runtime/delegation.ts) explicitly registers the SDK spawn tool because automatic registration in 0.2.2 omits the desktop approval callback. Each child has its own gateway observer, cancellation token, assignment and progress stream. Children share the workspace, job service and available MCP connections. They read task memory. Questions, skill selection, memory changes and further delegation stay with the parent.
- Stopping one child withdraws its approvals and leaves siblings running. [Agent state](src/shared/agents.ts) retains 32 recent steps per child while open. Reopening restores assignments and final reports from the parent transcript.

### Model requests and failures

[Discovery](src/desktop/connections.ts) runs in main. Model calls run in the worker. Both use [Electron networking](src/shared/model-fetch.ts) for system proxy and PAC support and reject redirects. Other processes can use their own network stacks.

[The request guard](src/runtime/confidential.ts) filters recognized credentials in text fields, removes the SDK placeholder bearer header for keyless connections and sets `store: false` for native Responses. Direct file reads check common private paths. These safeguards cannot sanitize arbitrary files, images, local transcripts or shell output.

Cline owns model retries. [The observer](src/runtime/requests.ts) tracks HTTP errors, streaming failures and timeouts. Avoid wrapping a whole turn in another retry loop because completed tools could run again. Manual Retry resends the original prompt before session startup and sends `continue` after startup. Discovery retries are separate. Check request counts in [retry tests](test-desktop/retries.mjs) when changing SDK versions.

## Data and concurrency

| Data            | Ownership, limits and recovery                                                                                                                                                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preferences     | [Settings](src/desktop/preferences.ts) serializes writes to `settings.json`. Electron safeStorage protects saved secrets when available. Otherwise newly entered secrets stay in memory. Destination changes can require re-entry.                                                                                                                                                                            |
| Conversation    | ClineCore stores sessions. History requests 500 recent SDK sessions before filtering by workspace and excluding subagents. Compaction changes model context while the UI retains the transcript.                                                                                                                                                                                                              |
| Task memory     | [TaskStore](src/runtime/task-store.ts) derives a directory under `cline/task-data` from the folder and session ID. Revision checks and serialized writes protect shared notes. The last ten Markdown versions share the same file. Each turn rebuilds instructions, notebook context and variables.                                                                                                           |
| Jobs and output | [Jobs](src/runtime/jobs.ts) streams combined stdout and stderr with backpressure. A result retains up to 32 MiB. The viewer and model read bounded pages. After worker loss, records without a tracked running job appear interrupted. This status cannot confirm OS process termination.                                                                                                                     |
| Workspace       | [Workspace I/O](src/desktop/workspace.ts) resolves real paths inside the selected folder for desktop file operations. Text editing accepts regular UTF-8 files up to 3 MiB. [Atomic writes](src/shared/atomic-write.ts) stage a sibling file, flush it and check the previous content before replacement when supplied. Concurrent writers can still race the final rename. Replacement can break hard links. |

**Two image paths.** Files and [sanitized chat links](src/ui/markdown.ts) open a local [preview](src/ui/FilePreview.svelte). Main checks the regular file, matching type, 32 MiB cap and PDF header for PDFs. The renderer revokes the temporary blob URL on close. SVG uses an image element. Only folders go to the system opener. Separately, model `read_files` uses SDK image capability. The output hook separates image blocks from text before applying the 12,000-character preview threshold. The SDK sends those blocks to the configured endpoint.

## Customization

- [Instructions](src/runtime/instructions.ts) use SDK discovery and command resolution. Managed Markdown lives under workspace `.cline` or global `CLINE_DIR`. Imported instructions are read-only in the UI. Top-level `.claude/commands` can supply workflow text. Native commands take precedence. Each turn rebuilds command context from retained history and current files.
- [Server resolution](src/desktop/servers.ts) uses profile registrations. A workspace entry overrides a global entry of the same name, even when disabled. [Discovery](src/runtime/servers.ts) connects concurrently before tool approval. Plan trusts the server's read-only hint. Calls require approval except under auto-approve all.
- HTTP and unused connections close after the turn. Used stdio servers can be reused by the same session with the same registration. An hour of inactivity, a server change, task deletion or shutdown clears relevant idle entries.

## Release checks

[Updates](src/desktop/updates.ts) runs in main. The renderer requests the latest stable release at startup. Main caches the promise across reloads. Clicking the version initiates a fresh check. Electron fetches the fixed GitHub API URL with a five-second timeout, credentials omitted and redirects rejected. The bubble opens a fixed repository URL built from a validated newer tag. Installation stays manual and independent of the model runtime.

## Packaging and release

[Extension builds](extensions/README.md) stage instructions, licenses, command binaries and optional MCP servers for each target. [Desktop packaging](packaging/desktop.mjs) copies them to `dist/defaults`. Electron Builder places them outside the archive under `resources/defaults`. [Packaging checks](packaging/check.cjs) compare staged files and packaged contents.

**Profile reset.** On startup under the single-instance lock, a missing or different `profile-version` causes deletion of `settings.json` and `cline/`, clearing Electron storage and cache, and reinstallation of defaults. The marker is written last. An interrupted reset retries on launch. There is no migration or merge.

The SDK is pinned. [The postinstall patch](packaging/sdk-compat.mjs) adapts one compiled simple-git import. Revisit it and npm overrides on SDK upgrades. Follow the [release process](CONTRIBUTING.md#release-process) and [validation checklist](docs/validation.md).
