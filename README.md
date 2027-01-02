# ClineGUI

ClineGUI is a desktop coding and systems engineering assistant for Windows 11 and Ubuntu. Connect the local Cline SDK to OpenAI Responses or an OpenAI-compatible Chat Completions endpoint. Work in a repository, edit documents, run commands and review tool output from one window.

[Published releases](https://github.com/aurelienizl/ClineGUI/releases) · [Release notes](docs/releases/2.6.0.md) · [Development](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md)

[Connect](#connect-and-work) · [Approvals](#modes-and-approvals) · [Files and preview](#files-terminal-and-recovery) · [Task memory](#task-memory) · [Jobs](#background-jobs-and-saved-output) · [Bundled skills](#bundled-skills) · [Troubleshooting](#troubleshooting)

## Install

> **Back up before changing versions.** Close ClineGUI and copy your [local profile](#local-data) to a private location. On first launch with a different or missing version marker, ClineGUI clears your saved connections and credentials, global customizations, server registrations, conversations, task memory, jobs and saved output. This applies to upgrades and downgrades, including patch releases. Restarting the same version preserves your data. Workspace files and SSH settings outside the profile stay in place.

Download your installer and `SHA256SUMS` from [v2.6.0](https://github.com/aurelienizl/ClineGUI/releases/tag/v2.6.0). Both packages are unsigned. Compare the hash of your download with the matching entry before installing.

### Windows 11 x64

Check the file in PowerShell with `Get-FileHash .\ClineGUI-2.6.0-win-x64.exe -Algorithm SHA256`. Run the installer as your normal user. It installs without elevation. Open ClineGUI from Start.

Put Git, ripgrep and project tools on PATH.

### Ubuntu Desktop 24.04+ x64

Check the file with `sha256sum cline-gui_2.6.0_amd64.deb`. From the download directory run `sudo apt install ./cline-gui_2.6.0_amd64.deb`. APT installs Git and ripgrep. Launch `cline-gui` as your normal user.

### Check for updates

ClineGUI checks this repository’s latest stable release on GitHub once at startup. Click the version number in the sidebar to check again. A small arrow next to ClineGUI opens the newer release in your browser. Download and install it manually on Windows or Ubuntu. **Back up your profile first.** Installing a different version resets local data on first launch.

The startup check fails silently when GitHub is unreachable. A manual check reports the result. There is no polling or automatic download.

## Connect and work

1. Open **Settings** with `Ctrl+,`. Choose **Chat Completions** for a compatible server or **OpenAI Responses** for the Responses API. Switching formats clears the key and headers in the draft.
2. Enter the final API base URL, such as `https://models.example.com/v1`. Both formats support custom endpoints and headers. Discovery and chat reject redirects. Keep secrets out of the URL.
3. Enter credentials. The OpenAI host requires HTTPS and an API key or an explicit `Authorization` header. The header takes precedence. If the gateway uses only a custom key header, leave **API key** empty. ClineGUI omits the bearer token.
4. ClineGUI queries `GET <base URL>/models` with the same credentials as chat. Select an **Act model** or enter an ID manually. An empty **Plan model** uses the Act model.
5. Choose **Save settings**, then **Open folder**. Try `/skill typst Plan a report on the parser and its tests.` in **Plan**. Switch to **Act** for commands, edits and PDF generation. Check the target and proposed action before approval.

Use a streaming endpoint. For models without tools, select **Advanced model settings → Tool calling → Text only**. This also disables interactive questions and MCP tools.

**Image input** is enabled by default. When you allow a file read, ClineGUI can send PNG, JPEG, GIF and WebP files to the configured model as images. The model and endpoint must support vision. For models without vision, disable **Image input** in **Advanced model settings**. For a local preview, [open the file](#files-terminal-and-recovery). For model feedback, ask the model to render page one of the Typst source to PNG and inspect it with `read_files`.

Use the sun or moon in the top bar to switch themes. Under **Settings → Appearance**, choose **Dark** (default), **Light** or **System**. The chat, editor and terminal switch together without interrupting the shell or discarding edits.

### Working offline

The editor, previews, terminal and [bundled tools](#bundled-skills) run locally. Chat requires a reachable model server. For a disconnected installation, provision that server locally or on the isolated network and stage the OS dependencies, project tools, fonts and packages you need. The Windows installer runs without elevation. An administrator must provision the Ubuntu package and its dependencies.

Review enabled MCP servers before the first prompt. ClineGUI can start a local server or contact a remote server to list tools before asking permission to call one. Disable unused remote servers and review web requests and shell commands. For enforced isolation, use your organization's network controls. The startup update check attempts to reach `api.github.com` even with a local model. Blocking it leaves local workflows available.

### Company networks

Model discovery and chat use the system proxy, including automatic proxy configuration (PAC). Use the model server's final HTTPS base URL in Settings. Keep the proxy address in your operating system's network settings. ClineGUI does not read VS Code's private settings.

- For a header such as `X-API-Key`, use **Settings → Custom headers → Add header**. Enter the exact name and value your gateway requires. Fill in **API key** only if it also requires bearer authentication.
- After connecting to your company network or VPN, refresh the model list and send a short test prompt. An endpoint may support chat without listing models. In that case enter the model ID manually.
- A proxy error or HTTP 407 points to routing or proxy sign-in. A certificate error means you should check the host and ask IT to verify the trusted certificate chain. Keep certificate verification enabled. HTTP 401 or 403 from the gateway usually calls for checking the header, key and model access.

### Modes and approvals

**Plan** omits the built-in editor and command tools. For MCP it relies on the server's read-only annotations. **Act** also offers editing, command execution and other MCP tools. Tools run with your operating-system permissions. Only enable servers you trust.

Under **Settings → Tool approvals**, choose when ClineGUI asks permission.

- **Ask every time** prompts for each tool call.
- **Auto-approve reads and waits** (default) allows file reads, code searches, task memory reads, job status checks, saved output reads and sleep. MCP calls still require approval.
- **Auto-approve all (YOLO)** allows all tools available in the current mode, including remote changes in Act.

For a job already running in the background, try “Wait 30 seconds, then check the build status.” The model can call `sleep` with `{"seconds":30}` in Plan or Act. The turn pauses for 1–3,600 whole seconds without polling. Chat shows the local wake time. On waking, the model receives the duration and can check the job. **Stop** cancels the wait. The timer never starts, stops or monitors the job itself.

### Conversations

- **History** shows tasks for the open folder from the latest 500 SDK sessions across all folders. Older tasks may be absent from search. Search titles with `Ctrl+K`. Start a new task with `Ctrl+N`. Use `Shift+Enter` for a new line in a prompt.
- Click the pencil beside your message, edit it and choose **Resend** or press Enter. This replaces that prompt and all later messages in the same conversation. **Cancel** or Esc restores the draft. Earlier file changes and commands stay in effect.
- Answer a question in its card. The main prompt remains a separate draft. Expand tool rows for inputs, results and elapsed time. Live command output keeps the latest 32,768 characters.
- Scroll up or select text to pause automatic scrolling. Click the down arrow to return to the latest response. Long approval requests scroll independently.
- **Stop** or Esc requests cancellation, including during retry delays. Review completed operations before resuming.

### File links in chat

Click a file link in a reply or subagent report to open it. Hover to check the workspace path. Text opens in the editor. PDFs and images open in the preview. Folders open in the system file manager. Links also work in reopened conversations. If a file moved or its lines changed, ask for a fresh reference.

To request citations, try “Link the report and the lines that implement the change.” The model can use standard Markdown such as `[Report](reports/study%20guide.pdf)`, `[Source](src/main.ts#L42)` or `[Selection](src/main.ts#L42-L60)`. Use workspace-relative paths with forward slashes. Paths outside the workspace and links to web addresses stay inactive.

### Task memory

Open **Task memory** in the top bar. Each conversation has its own memory. Click **Save changes**. New conversations persist the draft when you send the first prompt. Editing a prompt keeps this memory. Deleting the conversation removes it.

**Notebook** is one shared Markdown document. Use the outline to navigate headings. Open a notebook change from chat to review it in Task memory. **Task memory → History** holds the ten previous Markdown versions. Undo or restore a version, review the draft, then choose **Save changes**. Variables and instructions stay as they are.

Cline can read the notebook in Plan and Act. In Act the parent can create or replace a section with `notebook_update` or add evidence with `notebook_append` under your existing approval settings. Use unique Markdown headings such as `## Current state`, `## Decisions` and `## Remaining work`. A section runs up to the next heading, including when that heading starts a subsection. With a blank or omitted section, `notebook_append` keeps the supplied Markdown at the end of the notebook. In a named write, ClineGUI removes a repeated opening title and turns extra headings into bold labels so they stay inside the section. A conflicting save leaves the newer version intact. Copy your unsaved edits before reopening Task memory.

The parent is prompted to save durable findings at milestones, after delegated work and before handing off unfinished work. The model decides what to save. Check the notebook before relying on it, especially before pausing a task.

**Task instructions** are editable only by you. Up to 8,000 characters are sent on every turn, even after compaction. The notebook holds 64,000 characters. With tools enabled, each turn includes up to 4,000 characters, prioritizing working state, decisions, open work and the end of long notes, and the model can load the rest with `notebook_read`. Text-only mode includes the full notebook in the prompt.

**Variables** store plain-text values for reuse within a conversation. The model sees their values each turn. Each task allows up to 200 variables and 32,000 characters of values in total. In Plan and Act it can refresh them with `variables_read`. In Act it can create, update and delete them under your tool approval settings.

- Save confirmed values you expect to reuse, such as `HOST` = `build-01.internal` or `SERVICE` = `nginx`. Use up to 64 uppercase letters, digits and underscores. Start with a letter or underscore.
- Use `{{HOST}}` in commands, jobs and MCP string arguments. Expansion runs once before approval. Review the resolved target and shell quoting. Unknown names stop the call. References in chat, notebook text and built-in file edits stay literal.

Notebook text and its history, instructions, variable values and saved output are plain text. Keep credentials out of these fields and chat.

### Background jobs and saved output

In Act, try “Run the test suite as a local background job and review the last failure while it runs.” The model can start a job with `job_start`, inspect `job_status`, page through `read_output` and stop a job with `job_cancel`. The usual approvals apply. Plan can inspect existing local results. Local jobs start in the workspace with Bash or PowerShell and have no interactive input.

**Jobs and output** shows local jobs for the current conversation and saved tool results. The header counts running local jobs. Page through output, jump to the latest bytes, or copy a page. Use **Stop job** to cancel. Stopping a model turn leaves started jobs running. Closing the app normally or deleting the task stops local jobs. Reopening shows stored results. After a crash, an interrupted job has lost its connection to ClineGUI. Check whether the process is still running before starting it again.

Most text tool results over 12,000 characters become short previews with a saved output ID. Use **View saved output** in chat. The model can request 8 KiB pages by byte offset. Page boundaries adjust to keep UTF-8 characters intact. Each local result retains up to 32 MiB. This limit applies separately to every result. Upstream tools can have smaller limits. Remove completed output from the viewer to reclaim space. Removing a result leaves its preview in history. Its chat link reports that the saved output is unavailable.

### Files, terminal and recovery

The file editor, terminal, Settings, Customize, Task memory and Jobs open in dialogs over the workspace. Closing a dialog leaves the chat layout and scroll position unchanged. Saves, job completions and local errors appear as dismissible notifications.

Select a PDF or image up to 32 MiB in **Files** or follow its link in chat. Use the PDF toolbar to navigate pages or zoom. Click a PNG, JPEG, GIF, WebP, BMP or SVG image to switch between fit and original size. Scroll to inspect a large image. Press Esc to close the preview and keep your unsaved draft. Reopen the file to see changes on disk. Previewing a file is local and sends nothing to the model.

Open a UTF-8 file up to 3 MiB under **Files**. The editor detects syntax and offers a language selector, word wrap, find and replace (`Ctrl+F`), and go to line (`Alt+G`). Use the editor toolbar to add a selection or path and return to chat. Save with `Ctrl+S`. Close the dialog to keep your draft in memory. Click the filename in the top bar to resume. A dot marks unsaved edits. When you reopen a saved file, the editor picks up external changes. If another process changed the file, copy any unsaved changes before reloading.

Open the integrated terminal from the top bar. **Add output to chat** copies the retained terminal buffer, including up to 4,000 scrollback lines. Select text to copy only the selection. Check for secrets before sending. Closing the dialog keeps the shell running. Reopen it from the highlighted terminal button. Choose **End shell** to stop it. Changing folders or quitting also stops the shell.

Use Git for recovery. Commit important work before an editing task, and review `git status --short`, `git diff` and `git diff --cached` afterward. Inspect new files separately. Editing, reopening or deleting a conversation does not roll back files.

## Customize

Open **Customize** with `Ctrl+.` between turns. **Global** entries apply across folders. **Workspace** entries apply to the selected folder. New profiles include four offline skills. The [extension standard](extensions/README.md) describes how to add features. Defaults are installed once per version. User changes survive restarts of that version.

### Bundled skills

In Act, try one of these prompts. The model can run `d2`, `pdfcpu`, `typst` and `yq` by name on Windows and Linux. ClineGUI adds its bundled tools to the runtime’s PATH only. Your system PATH and interactive terminal stay unchanged.

- `/skill d2 Draw Sensor → Controller → Display. Save the source and a PNG.`
- `/skill pdfcpu Merge report.pdf and appendix.pdf into combined.pdf and verify its page count.`
- `/skill yq List active device names from devices.yaml.`
- `/skill typst Create a PDF report with the diagram from system.png.`

### Typst documents

Try `/skill typst Create an editable handover report and PDF using the A4 template` in Act. The [skill](extensions/typst/SKILL.md) uses the bundled compiler directly. Keep imports and assets local. Review output paths before approving commands because the compiler can overwrite an existing PDF. Replace all sample values in the [template](extensions/typst/assets/template.typ) and check the result before release.

### Workspace coding guides

The read-only `coding_style` tool can still use your own guides. Put `general.md` and language guides such as `cpp.md` under `.cline/skills/code-conformity/styles/` in your workspace.

### Protecting credentials

Use Settings and MCP authentication fields or an SSH alias. Keep credentials and personal information out of prompts, questions, notebook entries, task variables, logs and documents. The assistant is instructed to refuse destructive or exposing actions and pause on suspicious activity. If warned, revoke and rotate affected credentials privately. Never paste replacement values.

The app blocks some direct reads of common credential paths and filters recognized credentials from outgoing model messages. These are limited safeguards. Previously saved messages, terminal output, shell commands, MCP tools and unrecognized values can still expose data. Review tool requests and use a trusted endpoint.

### Instructions

Type `/` at the start of a prompt. Filter by typing `/skill` or `/workflow` followed by part of a name. Select with the arrow keys, insert with Enter or Tab, and dismiss with Esc. A short command such as `/typst` also works. Review the prompt before sending.

| Entry    | How it works                                                                                                            | Workspace file                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Rule     | Adds conventions to the model context.                                                                                  | `.cline/rules/<name>.md`        |
| Skill    | Loads task-specific guidance by command or through the skills tool. Include a description in the Markdown front matter. | `.cline/skills/<name>/SKILL.md` |
| Workflow | Supplies a repeatable prompt for a task.                                                                                | `.cline/workflows/<name>.md`    |

Global instructions use the same subdirectories under `cline` in the application profile. Changing scope moves the Markdown file. Move skills with supporting files as a complete folder using your file manager. Disabling an instruction sets `disabled: true` in its front matter. Imported instructions such as `AGENTS.md` open read-only. Refresh the list after external edits.

Changes take effect on the next prompt. After compaction or reopening a task, ClineGUI reloads enabled rules, previously invoked skills and the latest workflow from disk. Start a new task to clear task-specific instructions. Earlier messages can still contain old instructions.

Workspace Markdown commands in `.claude/commands/<name>.md` also appear as read-only workflows. Use letters, digits, underscores and hyphens in the filename. A matching Cline command takes precedence. The app reads the description and body and substitutes the text after the command for `$ARGUMENTS`. Claude-specific model and tool settings have no effect. Inline shell directives stay in the prompt as text. Review imported prompts before running them.

### Subagents

Ask for independent work in a normal prompt. For example, “Ask one subagent to check the parser's behavior and another to assess its tests. Summarize the gaps.” The model decides which calls to make. Give each child a distinct scope. They share the workspace, task notebook, variables and available MCP connections.

- **Plan** keeps the children on read-only tools. **Act** makes edits and commands available. Use separate files for simultaneous edits.
- **Ask every time** and **Auto-approve reads and waits** prompt before delegation. Child actions follow your normal approval preference and show the originating task. **Stop** cancels the current turn including delegated work. Check background jobs separately.
- Select a row in **Agent activity** to inspect the assignment, tool calls, time, report and reported token usage. **Stop agent** cancels just that assignment. The parent and siblings continue. File citations open over the inspector. Close the editor to return to the report.
- If a model request fails, check the assignment for retry progress, the HTTP status and any short reason the provider supplied. Token counts are cumulative across requests in the assignment. They do not measure the size of the last request.
- Children read task memory. The parent combines their findings and makes notebook updates.
- The inspector keeps previews of the latest 32 tool calls per agent while the conversation is open. Reopening restores assignments and final reports from the parent transcript. Each run uses additional model requests. Its usage appears separately from the parent context gauge.

### MCP servers

The bundled Typst server searches and reads offline documentation in Plan and Act. Use **Customize → MCP servers** to test, edit, disable or delete the registration. Compilation works independently of the server.

To add another server, choose a local executable (stdio), Streamable HTTP or SSE. Enter one argument per line for local commands. **Test connection** starts the process or contacts the server to list its tools. A failed connection appears in chat and the other tools remain available.

Registrations stay in your profile. A workspace server overrides a global entry with the same name, even if the override is disabled. Opening a repository does not import server registrations. Store secrets in environment values or headers. URLs and arguments are plain text. Re-enter protected values after changing the destination.

## Model settings and context

Plan and Act share advanced settings for temperature, reasoning, context and output limits, tool calling, iterations, consecutive mistakes and request timeout. Blank fields use SDK defaults. Options depend on the model and endpoint. The timeout covers each model request including streaming. Waiting for approval or command execution is separate.

Set the context window to the model's actual limit. The status gauge compares the latest input token count with that limit. Click for task totals and compaction time. Missing values appear as a dash. Reopened tasks may lack reasoning or pricing metrics.

**Basic** compaction trims context locally. **Agentic** asks a model to summarize older messages. You can choose a separate summary model on the same connection. Its context window inherits the profile value unless overridden. The original conversation remains visible.

## Troubleshooting

| Symptom                            | What to do                                                                                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No models appear                   | Check the base URL, key and headers. Refresh discovery or type the model ID manually.                                                                                                                                          |
| A request fails                    | Read the summary in chat. Open **Details** for longer errors. Correct authentication or configuration problems in Settings. Transient errors normally retry after 2, 4 and 8 seconds. Server retry hints may change the delay. |
| Retries run out or a stream breaks | Check the last response and completed tools. Choose **Retry** to send `continue` with the saved context. If startup failed, the button resends the original prompt. Your new draft stays intact.                               |
| Credentials disappear on restart   | Check the OS keyring. Without protected storage, credentials last for the current launch only.                                                                                                                                 |
| Saving fails                       | Check disk space and write permissions for the file and containing folder. The editor stages a replacement before updating the file. Keep the editor open while resolving the issue.                                           |

## Local data

Settings and history live in the per-user Electron profile, normally `%APPDATA%\ClineGUI` on Windows and `~/.config/ClineGUI` on Ubuntu. Close the app before backing up this directory. Keep the matching installer with the backup. Restoring an older profile under a different app version triggers another reset. Keep it private. When available, Electron safeStorage encrypts saved API keys, custom header values and MCP secrets. The app does not load connection credentials from the workspace's `.env`.

Prompts, code, paths, command output and tool results can be sent to the configured endpoint. Transcripts and command output can contain sensitive data. See [validation and known limits](docs/validation.md) for deployment checks and the [architecture guide](ARCHITECTURE.md) for process and storage details.
