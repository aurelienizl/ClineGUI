# ClineGUI

ClineGUI is a desktop coding and systems engineering assistant for Windows 11 and Ubuntu. Connect the local Cline SDK to your own OpenAI-compatible Chat Completions endpoint. Work in a repository, edit documents, run commands and review tool output from one window.

[Published releases](https://github.com/aurelienizl/ClineGUI/releases) · [Release notes](docs/releases/1.3.0.md) · [Development](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md)

## Install

Download the installer for your platform and `SHA256SUMS` from the release. Both packages are unsigned. Compare the hash of the downloaded file with the corresponding entry before installing. Close ClineGUI before upgrading.

| Platform                  | Check the download                                                               | Install                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows 11 x64            | In PowerShell, run `Get-FileHash .\ClineGUI-1.3.0-win-x64.exe -Algorithm SHA256` | Run `ClineGUI-1.3.0-win-x64.exe` as your normal user. The installer uses your profile and requests no elevation. Open ClineGUI from Start. |
| Ubuntu Desktop 24.04+ x64 | Run `sha256sum cline-gui_1.3.0_amd64.deb`                                        | From the download directory run `sudo apt install ./cline-gui_1.3.0_amd64.deb`. Launch `cline-gui` as your normal user.                    |

Electron, Node and the SSH client are bundled. APT installs Git and ripgrep on Ubuntu. On Windows, put Git, ripgrep and any needed project tools on PATH. The app version appears beside the logo.

## Connect and work

1. Open **Settings** with `Ctrl+,`. Enter the base URL including the API prefix, for example `https://models.example.com/v1`. Add your API key and any required custom headers. Keep secrets out of the URL.
2. ClineGUI queries `GET <base URL>/models` with the same credentials as chat. Focus **Act model** or **Plan model** and select a model, or enter an ID manually. An empty Plan model uses the Act model. An explicit `Authorization` header takes precedence over the generated bearer header.
3. Choose **Save settings**, then **Open folder**. Select **Plan** to explore local files or plan a diagnosis.
4. Switch to **Act** for commands or edits. For example, with a trusted SSH alias named `staging`, try `/skill systemd-service Diagnose nginx.service on staging over SSH. Read-only checks only.` Confirm the host and command before approving.

Use an endpoint that supports streaming and tool calling. For models without tools, select **Advanced model settings → Tool calling → Text only**. This also disables interactive questions and MCP tools. A keyless server receives a placeholder key through the SDK.

### Modes and approvals

**Plan** omits the built-in editor and command tools. For MCP it relies on the server's read-only annotations. **Act** also offers editing, command execution and other MCP tools. Tools run with your operating-system permissions. Only enable servers you trust.

Under **Settings → Tool approvals**, choose when ClineGUI asks permission.

- **Ask every time** prompts for each tool call.
- **Auto-approve reads and waits** (default) allows file reads, code searches, task memory reads, job status checks, saved output reads and sleep. MCP calls still require approval.
- **Auto-approve all (YOLO)** allows all tools available in the current mode, including remote changes in Act.

For a job already running in the background, try “Wait 30 seconds, then check the build status.” The model can call `sleep` with `{"seconds":30}` in Plan or Act. The turn pauses for 1–3,600 whole seconds without polling. Chat shows the local wake time. On waking, the model receives the duration and can check the job. **Stop** cancels the wait. The timer never starts, stops or monitors the job itself.

### Conversations

- **History** lists recent tasks for the open folder. Search titles with `Ctrl+K`. Start a new task with `Ctrl+N`. Use `Shift+Enter` for a new line in a prompt.
- Click the pencil beside your message, edit it and choose **Resend** or press Enter. This replaces that prompt and all later messages in the same conversation. **Cancel** or Esc restores the draft. Earlier file changes and commands stay in effect.
- Answer a question in its card. The main prompt remains a separate draft. Expand tool rows for inputs, results and elapsed time. Live command output keeps the latest 32,768 characters.
- Scroll up or select text to pause automatic scrolling. Click the down arrow to return to the latest response. Long approval requests scroll independently.
- **Stop** or Esc requests cancellation, including during retry delays. Review completed operations before resuming.

### Task memory

Open **Task memory** in the top bar. Each conversation has its own memory. Click **Save changes**. New conversations persist the draft when you send the first prompt. Editing a prompt keeps this memory. Deleting the conversation removes it.

**Notebook** is one shared Markdown document. Use headings to build the outline, add findings and next steps, or pin a response, tool block or output page. The model can read the notebook in Plan and Act. In Act it can append text or replace one exact excerpt under your usual approval settings. If another edit conflicts with yours, copy your draft and reopen Task memory.

**Task instructions** are editable only by you. Up to 8,000 characters are sent on every turn, even after compaction. The notebook holds 64,000 characters. With tools enabled, each turn starts with a 4,000-character preview and the model can load the rest with `notebook_read`.

**Variables & secrets** is a searchable table. Names use uppercase letters, digits and underscores and must start with a letter or underscore. For example, add `HOST` with value `build-01.internal`. The model can list variables and secret names in Plan or Act. In Act it can create, update and delete ordinary variables. Only you can manage secrets.

- Use `{{HOST}}` in commands, jobs and MCP string arguments. Expansion runs once before approval. Review the expanded command, including shell quoting. Unknown names stop the call. References in chat, notebook text and file edits stay literal.
- For SSH, select **Add secret**, name it `SSH_PASSWORD`, and enter the password, exact login (for example `alice@build-01.internal`) and port. The model can call the bundled SSH tool with `{"host":"alice@{{HOST}}","port":22,"password":"{{SSH_PASSWORD}}","command":"hostname"}`. Approval shows the expanded target and the secret reference. Changing the host, user or port to another destination blocks that credential.
- Only the bundled SSH password field currently accepts secret references. **Store only** keeps a named secret unavailable to tools. Re-create the entry to change its binding. The app encrypts saved secrets with OS storage where available. Otherwise re-enter them after restarting. Instructions and secret changes apply on the next turn.

Notebook text, instructions, variable values and saved output are plain text. Keep credentials out of these fields and chat. Draft task memory from pre-release builds is not imported. Back up your profile before upgrading.

### Background jobs and saved output

In Act, try “Run the test suite as a local background job and review the last failure while it runs.” The model can start a job with `job_start`, inspect `job_status`, page through `read_output` and stop a job with `job_cancel`. The usual approvals apply. Plan can inspect existing local results. Local jobs start in the workspace with Bash or PowerShell and have no interactive input.

**Jobs and output** shows local jobs for the current conversation and saved tool results. The header counts running local jobs. Page through output, jump to the latest bytes, copy a page or pin it to the notebook. Use **Stop job** to cancel. Stopping a model turn leaves started jobs running. Closing the app normally or deleting the task stops local jobs. Reopening shows stored results. An interrupted worker cannot resume a running process.

Tool results over 12,000 characters become short previews with a saved output ID. Use **View saved output** in chat. The model can request 8 KiB pages by byte offset. Page boundaries adjust to keep UTF-8 characters intact. Each local result retains up to 32 MiB. Upstream tools can have smaller limits. Remove completed output from the viewer to reclaim space. Removing a result leaves its preview in history. Its chat link reports that the saved output is unavailable.

### Files, terminal and recovery

Drag the sidebar’s right edge, the editor’s left edge or the terminal’s top edge to resize the workspace. ClineGUI remembers each size on this device. Double-click a divider to restore its default. You can also focus a divider with `Tab`, move it with the arrow keys (hold `Shift` for larger steps), or press `Enter` to reset it.

Open a UTF-8 file up to 3 MiB under **Files**. The editor detects syntax and offers a language selector, word wrap, find and replace (`Ctrl+F`), and go to line (`Alt+G`). Use the editor toolbar to add a selection or path to chat. Save with `Ctrl+S`. If another process changed the file, copy any unsaved changes before reloading.

Open the integrated terminal from the top bar. **Add output to chat** copies the retained terminal buffer, including up to 4,000 scrollback lines. Select text to copy only the selection. Check for secrets before sending. Hiding the panel keeps the shell alive. Ending the shell, changing folders or quitting stops it.

Use Git for recovery. Commit important work before an editing task, and review `git status --short`, `git diff` and `git diff --cached` afterward. Inspect new files separately. Editing, reopening or deleting a conversation does not roll back files.

## Customize

Open **Customize** with `Ctrl+.` between turns. **Global** entries apply across folders. **Workspace** entries apply to the selected folder. New profiles include one MCP server, an engineering rule and four diagnostic skills. The **Workflows** tab starts empty. Create your own under **Customize → Workflows**.

| Entry                     | Purpose                                                                                    | Example                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| MCP · `ssh`               | Runs remote commands, background jobs and SFTP in Act.                                     | “Check uptime on staging via SSH.”                                     |
| Rule · `engineering`      | Guides concise answers, clarification, evidence collection, safe changes and verification. | Adapt it to your team's runbook.                                       |
| Skill · `systemd-service` | Correlates unit state, exit codes and journal events.                                      | `/skill systemd-service Why is api.service restarting on web-1?`       |
| Skill · `host-pressure`   | Distinguishes CPU, memory and I/O pressure.                                                | `/skill host-pressure Investigate slow requests on web-1.`             |
| Skill · `disk-usage`      | Checks blocks, inodes, quotas and deleted open files.                                      | `/skill disk-usage Why can't the app write to /var on web-1?`          |
| Skill · `network-path`    | Locates DNS, TCP, TLS or HTTP errors from the affected client.                             | `/skill network-path Check https://api.example.com/health from web-1.` |

Each profile imports a server name or instruction path once. Deleted entries stay deleted. The [extensions directory](extensions/README.md) contains the defaults included in the installer. Custom servers, modified instructions and user workflows stay in place. Existing entries with the same name take precedence. You can disable or remove the new defaults.

### Instructions

Type `/` at the start of a prompt. Filter by typing `/skill` or `/workflow` followed by part of a name. Select with the arrow keys, insert with Enter or Tab, and dismiss with Esc. A short command such as `/disk-usage` also works. Review the prompt before sending.

| Entry    | How it works                                                                                                            | Workspace file                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Rule     | Adds conventions to the model context.                                                                                  | `.cline/rules/<name>.md`        |
| Skill    | Loads task-specific guidance by command or through the skills tool. Include a description in the Markdown front matter. | `.cline/skills/<name>/SKILL.md` |
| Workflow | Supplies a repeatable prompt for a task.                                                                                | `.cline/workflows/<name>.md`    |

Global instructions use the same subdirectories under `cline` in the application profile. Changing scope moves the Markdown file. Move skills with supporting files as a complete folder using your file manager. Disabling an instruction sets `disabled: true` in its front matter. Imported instructions such as `AGENTS.md` open read-only. Refresh the list after external edits.

Changes take effect on the next prompt. After compaction or reopening a task, ClineGUI reloads enabled rules, previously invoked skills and the latest workflow from disk. Start a new task to clear task-specific instructions. Earlier messages can still contain old instructions.

### MCP servers

The installer supplies a standalone `ssh-mcp` executable and registers it as a **Local command (stdio)** named `ssh`. You can edit, disable or delete it like any other server. **Test connection** starts the executable and lists its four tools without contacting a remote host.

To restore it, add a local command named `ssh` and choose the executable under `resources/defaults/bin` in the installation directory. On Windows, set the working directory to that folder and use `.\ssh-mcp.exe` as the executable.

1. Use a private key, SSH agent or [named SSH secret](#task-memory). Obtain the server's verified public host key from your administrator and put it in `~/.ssh/known_hosts` under the actual hostname or IP. Use `[hostname]:port` for a nonstandard port. The [SSH setup guide](extensions/README.md#ssh) covers aliases, key locations and jump hosts. Linux and Windows accept the same tool arguments and SSH configuration syntax.
2. In **Act**, specify the target and symptom. Calling `ssh_exec` with just `host` checks the remote hostname and account using `hostname && whoami`. Supply `command` to run a specific check. You can also specify a `port`. Calls use a fresh shell by default. Supply a shell name to reuse a noninteractive POSIX session for up to five idle minutes.
3. Review each command. **Auto-approve all** also allows remote changes without prompting. Commands and results enter the conversation and can reach your model provider. Keep secrets out of both.

Foreground operations default to 30 seconds. To change this, add an argument such as `-timeout=60s` and adjust the MCP timeout in the server editor. Custom arguments or environment entries disable named SSH passwords. Use a key or agent with those settings. A stopped or timed-out SSH connection can leave remote work running. Verify state before retrying. Output over 1 MiB per foreground command stream aborts the call.

For longer remote operations, ask the model to start `ssh_job_start` and check or cancel that ID with `ssh_job` in the same conversation. SSH jobs are managed in chat, separately from the local jobs panel. The SSH plugin keeps up to 8 MiB per job until 15 minutes after completion. Its process closes after an hour of inactivity, server edits, task deletion or app exit. Closing the connection cannot guarantee termination on the host.

Use `ssh_files` for SFTP directory listings, partial reads, revision-checked text writes and binary transfers. Review the host, paths and direction before approving. See [SSH v2 tools](extensions/README.md#ssh-v2-tools) for limits and examples.

To add another server, choose a local executable (stdio), Streamable HTTP or SSE. Enter one argument per line for local commands. **Test connection** starts the process or contacts the server to list its tools. A failed connection appears in chat and the other tools remain available.

Registrations stay in your profile. A workspace server overrides a global entry with the same name, even if the override is disabled. Opening a repository does not import server registrations. Store secrets in environment values or headers. URLs and arguments are plain text. Re-enter protected values after changing the destination.

## Model settings and context

Plan and Act share advanced settings for temperature, reasoning, context and output limits, tool calling, iterations, consecutive mistakes and request timeout. Blank fields use SDK defaults. Options depend on the model and endpoint. The timeout covers each model request including streaming. Waiting for approval or command execution is separate.

Set the context window to the model's actual limit. The status gauge compares the latest input token count with that limit. Click for task totals and compaction time. Missing values appear as a dash. Reopened tasks may lack reasoning or pricing metrics.

**Basic** compaction trims context locally. **Agentic** asks a model to summarize older messages. You can choose a separate summary model on the same connection. Its context window inherits the profile value unless overridden. The original conversation remains visible.

## Troubleshooting

| Symptom                            | What to do                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No models appear                   | Check the base URL, key and headers. Refresh discovery or type the model ID manually.                                                                                                            |
| A request fails                    | Expand its error in chat. Correct authentication or configuration problems in Settings. Transient errors normally retry after 2, 4 and 8 seconds. Server retry hints may change the delay.       |
| Retries run out or a stream breaks | Check the last response and completed tools. Choose **Retry** to send `continue` with the saved context. If startup failed, the button resends the original prompt. Your new draft stays intact. |
| Credentials disappear on restart   | Check the OS keyring. Without protected storage, credentials last for the current launch only.                                                                                                   |
| Saving fails                       | Check disk space and write permissions for the file and containing folder. The editor stages a replacement before updating the file. Keep the editor open while resolving the issue.             |

## Local data

Settings and history live in the per-user Electron profile, normally `%APPDATA%\ClineGUI` on Windows and `~/.config/ClineGUI` on Ubuntu. Close the app before backing up this directory. Keep it private. When available, Electron safeStorage encrypts saved API keys, custom header values and MCP secrets. The app does not load connection credentials from the workspace's `.env`.

Prompts, code, paths, command output and tool results can be sent to the configured endpoint. Transcripts and command output can contain sensitive data. See [validation and known limits](docs/validation.md) for deployment checks and the [architecture guide](ARCHITECTURE.md) for process and storage details.
