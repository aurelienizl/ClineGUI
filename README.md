# ClineGUI

ClineGUI is a desktop coding and systems engineering assistant for Windows 11 and Ubuntu. Connect the local Cline SDK to your own OpenAI-compatible Chat Completions endpoint. Work in a repository, edit documents, run commands and review tool output from one window.

[Published releases](https://github.com/aurelienizl/ClineGUI/releases) · [Release notes](docs/releases/1.6.0.md) · [Development](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md)

## Install

Download the installer for your platform and `SHA256SUMS` from the release. Both packages are unsigned. Compare the hash of the downloaded file with the corresponding entry before installing. Close ClineGUI before upgrading.

| Platform                  | Check the download                                                               | Install                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows 11 x64            | In PowerShell, run `Get-FileHash .\ClineGUI-1.6.0-win-x64.exe -Algorithm SHA256` | Run `ClineGUI-1.6.0-win-x64.exe` as your normal user. The installer uses your profile and requests no elevation. Open ClineGUI from Start. |
| Ubuntu Desktop 24.04+ x64 | Run `sha256sum cline-gui_1.6.0_amd64.deb`                                        | From the download directory run `sudo apt install ./cline-gui_1.6.0_amd64.deb`. Launch `cline-gui` as your normal user.                    |

Electron and Node are bundled. APT installs Git, ripgrep and the OpenSSH client on Ubuntu. Windows users need the [OpenSSH Client optional feature](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_install_firstuse) for SSH work. On Windows, put Git, ripgrep and any needed project tools on PATH. The app version appears beside the logo.

## Connect and work

1. Open **Settings** with `Ctrl+,`. Enter the base URL including the API prefix, for example `https://models.example.com/v1`. Add your API key and any required custom headers. Keep secrets out of the URL.
2. ClineGUI queries `GET <base URL>/models` with the same credentials as chat. Focus **Act model** or **Plan model** and select a model, or enter an ID manually. An empty Plan model uses the Act model. An explicit `Authorization` header takes precedence over the generated bearer header.
3. Choose **Save settings**, then **Open folder**. Select **Plan** to explore local files or plan a diagnosis.
4. Try `/skill code-review Review the parser and its tests.` Switch to **Act** for commands, edits and PDF generation. Check the target and proposed action before approval.

Use an endpoint that supports streaming and tool calling. For models without tools, select **Advanced model settings → Tool calling → Text only**. This also disables interactive questions and MCP tools. A keyless server receives a placeholder key through the SDK.

Under **Settings → Appearance**, choose **Dark** (default), **Light** or **System**. The chat, editor and terminal switch together without interrupting the shell or discarding edits.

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

**Notebook** is one shared Markdown document. Choose **Show beside chat** to watch it update as you work. Use headings for the outline and pin a response, agent report, tool block or output page. **Task memory → History** holds the ten previous Markdown versions. Undo or restore a version, review the draft, then choose **Save changes**. Variables and instructions stay as they are.

Cline can read the notebook in Plan and Act. In Act the parent can create or replace a section with `notebook_update` or add evidence with `notebook_append` under your existing approval settings. Use unique Markdown headings such as `## Current state`, `## Decisions` and `## Remaining work`. A section runs up to the next heading, including when that heading starts a subsection. With a blank or omitted section, `notebook_append` keeps the supplied Markdown at the end of the notebook. In a named write, ClineGUI removes a repeated opening title and turns extra headings into bold labels so they stay inside the section. A conflicting save leaves the newer version intact. Copy your unsaved edits before reopening Task memory.

The parent is prompted to save durable findings at milestones, after delegated work and before handing off unfinished work. The model decides what to save. Check the notebook before relying on it, especially before pausing a task.

**Task instructions** are editable only by you. Up to 8,000 characters are sent on every turn, even after compaction. The notebook holds 64,000 characters. With tools enabled, each turn includes up to 4,000 characters, prioritizing working state, decisions, open work and the end of long notes, and the model can load the rest with `notebook_read`.

**Variables** store plain-text values for reuse within a conversation. The model sees their values each turn. In Plan and Act it can refresh them with `variables_read`. In Act it can create, update and delete them under your tool approval settings.

- Save confirmed values you expect to reuse, such as `HOST` = `build-01.internal` or `SERVICE` = `nginx`. Use up to 64 uppercase letters, digits and underscores. Start with a letter or underscore.
- Use `{{HOST}}` in commands, jobs and MCP string arguments. For example, `ssh_exec` can use `{"host":"alice@{{HOST}}","command":"uptime"}`. Expansion runs once before approval. Review the resolved target and shell quoting. Unknown names stop the call. References in chat, notebook text and built-in file edits stay literal.

Notebook text and its history, instructions, variable values and saved output are plain text. Keep credentials out of these fields and chat.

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

Open **Customize** with `Ctrl+.` between turns. **Global** entries apply across folders. **Workspace** entries apply to the selected folder. New profiles include two MCP servers, one assistant rule and three skills. There are no bundled workflows. Create your own under **Customize → Workflows**.

| Entry                             | Purpose                                                                 | Example                                                                               |
| --------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| MCP · `ssh`                       | Remote commands, jobs and SFTP in Act.                                  | “Check uptime on staging via SSH.”                                                    |
| MCP · `typst`                     | Create a template and compile a local PDF in Act.                       | “Compile handover.typ.”                                                               |
| Rule · `assistant`                | Concise, evidence-based answers and confidential handling.              | Adapt it to your team's conventions.                                                  |
| Skill · `code-review`             | Review correctness, regression tests and documented defensive controls. | `/skill code-review Review src/parser.ts`                                             |
| Skill · `code-conformity`         | Check project rules, C or C++ references and language-specific syntax.  | `/skill code-conformity Check src/ against our style guide`                           |
| Skill · `technical-documentation` | Draft a controlled procedure, specification or verification report.     | `/skill technical-documentation Draft a handover procedure from the approved runbook` |

On upgrade, the app removes unchanged bundled systems skills, the engineering rule and the old change review workflow. It compares previously installed files against their original contents.

Each profile imports a server name or instruction path once. Deleted entries stay deleted. The [extensions directory](extensions/README.md) contains the defaults included in the installer. Custom servers, modified instructions and user workflows stay in place. Existing entries with the same name take precedence. You can disable or remove the new defaults.

### Standards and technical documents

For C and C++, identify the authorized Markdown standards folder in your request. The conformity skill references `coding_style-c.md` and `coding_style-cxx.md` by section and PDF page. These personal-use documents are excluded from the build. Only use them where permitted, including on the selected model endpoint. Without an authorized source, the skill reports the missing coverage and uses project conventions and generic checks.

In Act, the [documentation skill](extensions/skills/technical-documentation/SKILL.md) creates an editable A4 [Typst template](extensions/mcp/typst/template.typ) with revision control, responsible roles, hold points and a verification matrix. Replace the sample values and review evidence before release. The bundled compiler works offline on Windows and Linux x64. Keep content in one `.typ` file with embedded fonts. Building `handover.typ` creates `handover.pdf`, then `handover-2.pdf` on a second build. Existing files are preserved.

### Protecting credentials

Use Settings and MCP authentication fields or an SSH alias. Keep credentials and personal information out of prompts, questions, notebook entries, task variables, logs and documents. The assistant is instructed to refuse destructive or exposing actions and pause on suspicious activity. If warned, revoke and rotate affected credentials privately. Never paste replacement values.

The app blocks some direct reads of common credential paths and filters recognized credentials from outgoing model messages. These are limited safeguards. Previously saved messages, terminal output, shell commands, MCP tools and unrecognized values can still expose data. Review tool requests and use a trusted endpoint.

### Instructions

Type `/` at the start of a prompt. Filter by typing `/skill` or `/workflow` followed by part of a name. Select with the arrow keys, insert with Enter or Tab, and dismiss with Esc. A short command such as `/code-review` also works. Review the prompt before sending.

| Entry    | How it works                                                                                                            | Workspace file                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Rule     | Adds conventions to the model context.                                                                                  | `.cline/rules/<name>.md`        |
| Skill    | Loads task-specific guidance by command or through the skills tool. Include a description in the Markdown front matter. | `.cline/skills/<name>/SKILL.md` |
| Workflow | Supplies a repeatable prompt for a task.                                                                                | `.cline/workflows/<name>.md`    |

Global instructions use the same subdirectories under `cline` in the application profile. Changing scope moves the Markdown file. Move skills with supporting files as a complete folder using your file manager. Disabling an instruction sets `disabled: true` in its front matter. Imported instructions such as `AGENTS.md` open read-only. Refresh the list after external edits.

Changes take effect on the next prompt. After compaction or reopening a task, ClineGUI reloads enabled rules, previously invoked skills and the latest workflow from disk. Start a new task to clear task-specific instructions. Earlier messages can still contain old instructions.

Workspace Markdown commands in `.claude/commands/<name>.md` also appear as read-only workflows. Use letters, digits, underscores and hyphens in the filename. A matching Cline command takes precedence. The app reads the description and body and substitutes the text after the command for `$ARGUMENTS`. Claude-specific model and tool settings have no effect. Inline shell directives stay in the prompt as text. Review imported prompts before running them.

### Subagents

Ask for independent work in a normal prompt or run `/skill code-review` with a set of files. For example, “Ask one subagent to check the parser's behavior and another to assess its tests. Summarize the gaps.” The model decides which calls to make. Give each child a distinct scope. They share the workspace, task notebook, variables and available MCP connections.

- **Plan** keeps the children on read-only tools. **Act** makes edits and commands available. Use separate files for simultaneous edits.
- **Ask every time** and **Auto-approve reads and waits** prompt before delegation. Child actions follow your normal approval preference and show the originating task. **Stop** cancels the current turn including delegated work. Check background jobs separately.
- Select a row in **Agent activity** to inspect the assignment, tool calls, time, report and reported token usage. **Stop agent** cancels just that assignment. The parent and siblings continue. The inspector temporarily replaces the editor without discarding its buffer. Esc closes the inspector first.
- If a model request fails, check the assignment for retry progress, the HTTP status and any short reason the provider supplied. Token counts are cumulative across requests in the assignment. They do not measure the size of the last request.
- Children read task memory. The parent combines their findings and makes notebook updates. You can also pin a report yourself.
- The inspector keeps previews of the latest 32 tool calls per agent while the conversation is open. Reopening restores assignments and final reports from the parent transcript. Each run uses additional model requests. Its usage appears separately from the parent context gauge.

### MCP servers

The installer supplies a standalone `ssh-mcp` executable and registers it as a **Local command (stdio)** named `ssh`. You can edit, disable or delete it like any other server. **Test connection** starts the executable and lists its four tools without contacting a remote host.

To restore it, add a local command named `ssh` and choose the executable under `resources/defaults/bin` in the installation directory. On Windows, set the working directory to that folder and use `.\ssh-mcp.exe` as the executable.

1. Verify the host key independently and connect once in a terminal to establish trust. OpenSSH uses your SSH config, agent and keys. To specify a key, add `SSH_IDENTITY_FILE` under **Customize → MCP servers → ssh → Environment variables**.
2. For password login, set `SSH_HOST`, `SSH_USER` and `SSH_PASSWORD` there. Set `SSH_PORT` for a nonstandard port. Use one registration per password destination. The [SSH setup guide](extensions/README.md#ssh) covers aliases, jump hosts and login options.
3. In **Act**, use an authorized alias or configured destination. With a configured destination, `ssh_exec` takes `{"command":"uptime"}`. Omitting the command returns hostname and account information, which can be sensitive. Otherwise include `host` and optionally `port`. A named POSIX shell retains state for five idle minutes.
4. Review each command. **Auto-approve all** also allows remote changes without prompting. Commands and results enter the conversation and can reach your model provider. Keep secrets out of both.

Foreground operations default to 30 seconds. To change this, add an argument such as `-timeout=60s` and adjust the MCP timeout in the server editor. A stopped or timed-out SSH connection can leave remote work running. Verify state before retrying. Output over 1 MiB per foreground command stream aborts the call.

For longer remote operations, ask the model to start `ssh_job_start` and check or cancel that ID with `ssh_job` in the same conversation. SSH jobs are managed in chat, separately from the local jobs panel. The SSH plugin keeps up to 8 MiB per job until 15 minutes after completion. Its process closes after an hour of inactivity, server edits, task deletion or app exit. Closing the connection cannot guarantee termination on the host.

Use `ssh_files` for SFTP directory listings, partial reads, revision-checked text writes and binary transfers. Review the host, paths and direction before approving. See [SSH tools](extensions/README.md#ssh-tools) for limits and examples.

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
