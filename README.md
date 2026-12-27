# ClineGUI

ClineGUI is a desktop coding and systems engineering assistant for Windows 11 and Ubuntu. Connect the local Cline SDK to OpenAI Responses or an OpenAI-compatible Chat Completions endpoint. Work in a repository, edit documents, run commands and review tool output from one window.

[Published releases](https://github.com/aurelienizl/ClineGUI/releases) · [Release notes](docs/releases/2.2.0.md) · [Development](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md)

## Install

> **Back up before changing versions.** Close ClineGUI and copy your [local profile](#local-data) to a private location. On first launch with a different or missing version marker, ClineGUI clears your saved connections and credentials, global customizations, server registrations, conversations, task memory, jobs and saved output. This includes upgrades from v1 and v2 previews. Restarting the same version preserves your data. Workspace files and SSH settings outside the profile stay in place.

Download your installer and `SHA256SUMS` from [v2.2.0](https://github.com/aurelienizl/ClineGUI/releases/tag/v2.2.0). Both packages are unsigned. Compare the hash of your download with the matching entry before installing.

### Windows 11 x64

Check the file in PowerShell with `Get-FileHash .\ClineGUI-2.2.0-win-x64.exe -Algorithm SHA256`. Run the installer as your normal user. It installs without elevation. Open ClineGUI from Start.

Put Git, ripgrep and project tools on PATH. SSH work requires the [OpenSSH Client optional feature](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_install_firstuse).

### Ubuntu Desktop 24.04+ x64

Check the file with `sha256sum cline-gui_2.2.0_amd64.deb`. From the download directory run `sudo apt install ./cline-gui_2.2.0_amd64.deb`. APT installs Git, ripgrep and the OpenSSH client. Launch `cline-gui` as your normal user.

## Connect and work

1. Open **Settings** with `Ctrl+,`. Choose **Chat Completions** for a compatible server or **OpenAI Responses** for the Responses API. Switching formats clears the key and headers in the draft.
2. Enter the final API base URL, such as `https://models.example.com/v1`. Both formats support custom endpoints and headers. Discovery and chat reject redirects. Keep secrets out of the URL.
3. Enter credentials. The OpenAI host requires HTTPS and an API key or an explicit `Authorization` header. The header takes precedence. If the gateway uses only a custom key header, leave **API key** empty. ClineGUI omits the bearer token.
4. ClineGUI queries `GET <base URL>/models` with the same credentials as chat. Select an **Act model** or enter an ID manually. An empty **Plan model** uses the Act model.
5. Choose **Save settings**, then **Open folder**. Try `/skill code-review Review the parser and its tests.` in **Plan**. Switch to **Act** for commands, edits and PDF generation. Check the target and proposed action before approval.

Use a streaming endpoint. For models without tools, select **Advanced model settings → Tool calling → Text only**. This also disables interactive questions and MCP tools.

Use the sun or moon in the top bar to switch themes. Under **Settings → Appearance**, choose **Dark** (default), **Light** or **System**. The chat, editor and terminal switch together without interrupting the shell or discarding edits.

[File links](#file-links-in-chat) · [Task memory](#task-memory) · [Background jobs](#background-jobs-and-saved-output) · [Customize](#customize) · [Troubleshooting](#troubleshooting)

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

- **History** lists recent tasks for the open folder. Search titles with `Ctrl+K`. Start a new task with `Ctrl+N`. Use `Shift+Enter` for a new line in a prompt.
- Click the pencil beside your message, edit it and choose **Resend** or press Enter. This replaces that prompt and all later messages in the same conversation. **Cancel** or Esc restores the draft. Earlier file changes and commands stay in effect.
- Answer a question in its card. The main prompt remains a separate draft. Expand tool rows for inputs, results and elapsed time. Live command output keeps the latest 32,768 characters.
- Scroll up or select text to pause automatic scrolling. Click the down arrow to return to the latest response. Long approval requests scroll independently.
- **Stop** or Esc requests cancellation, including during retry delays. Review completed operations before resuming.

### File links in chat

Click a file link in a reply or subagent report to open it. Hover to check the workspace path. Text opens in the editor and PDFs open in an in-app preview. Images and folders open in the system viewer. Links also work in reopened conversations. If a file moved or its lines changed, ask for a fresh reference.

To request citations, try “Link the report and the lines that implement the change.” The model can use standard Markdown such as `[Report](reports/study%20guide.pdf)`, `[Source](src/main.ts#L42)` or `[Selection](src/main.ts#L42-L60)`. Use workspace-relative paths with forward slashes. Paths outside the workspace and links to web addresses stay inactive.

### Task memory

Open **Task memory** in the top bar. Each conversation has its own memory. Click **Save changes**. New conversations persist the draft when you send the first prompt. Editing a prompt keeps this memory. Deleting the conversation removes it.

**Notebook** is one shared Markdown document. Use the outline to navigate headings. Open a notebook change from chat to review it in Task memory. **Task memory → History** holds the ten previous Markdown versions. Undo or restore a version, review the draft, then choose **Save changes**. Variables and instructions stay as they are.

Cline can read the notebook in Plan and Act. In Act the parent can create or replace a section with `notebook_update` or add evidence with `notebook_append` under your existing approval settings. Use unique Markdown headings such as `## Current state`, `## Decisions` and `## Remaining work`. A section runs up to the next heading, including when that heading starts a subsection. With a blank or omitted section, `notebook_append` keeps the supplied Markdown at the end of the notebook. In a named write, ClineGUI removes a repeated opening title and turns extra headings into bold labels so they stay inside the section. A conflicting save leaves the newer version intact. Copy your unsaved edits before reopening Task memory.

The parent is prompted to save durable findings at milestones, after delegated work and before handing off unfinished work. The model decides what to save. Check the notebook before relying on it, especially before pausing a task.

**Task instructions** are editable only by you. Up to 8,000 characters are sent on every turn, even after compaction. The notebook holds 64,000 characters. With tools enabled, each turn includes up to 4,000 characters, prioritizing working state, decisions, open work and the end of long notes, and the model can load the rest with `notebook_read`.

**Variables** store plain-text values for reuse within a conversation. The model sees their values each turn. In Plan and Act it can refresh them with `variables_read`. In Act it can create, update and delete them under your tool approval settings.

- Save confirmed values you expect to reuse, such as `HOST` = `build-01.internal` or `SERVICE` = `nginx`. Use up to 64 uppercase letters, digits and underscores. Start with a letter or underscore.
- Use `{{HOST}}` in commands, jobs and MCP string arguments. For example, `ssh_exec` can use `{"host":"alice@{{HOST}}","command":"uptime"}`. Expansion runs once before approval. Review the resolved target and shell quoting. Unknown names stop the call. References in chat, notebook text and built-in file edits stay literal.

Notebook text and its history, instructions, variable values and saved output are plain text. Keep credentials out of these fields and chat.

### Background jobs and saved output

In Act, try “Run the test suite as a local background job and review the last failure while it runs.” The model can start a job with `job_start`, inspect `job_status`, page through `read_output` and stop a job with `job_cancel`. The usual approvals apply. Plan can inspect existing local results. Local jobs start in the workspace with Bash or PowerShell and have no interactive input.

**Jobs and output** shows local jobs for the current conversation and saved tool results. The header counts running local jobs. Page through output, jump to the latest bytes, or copy a page. Use **Stop job** to cancel. Stopping a model turn leaves started jobs running. Closing the app normally or deleting the task stops local jobs. Reopening shows stored results. An interrupted worker cannot resume a running process.

Tool results over 12,000 characters become short previews with a saved output ID. Use **View saved output** in chat. The model can request 8 KiB pages by byte offset. Page boundaries adjust to keep UTF-8 characters intact. Each local result retains up to 32 MiB. Upstream tools can have smaller limits. Remove completed output from the viewer to reclaim space. Removing a result leaves its preview in history. Its chat link reports that the saved output is unavailable.

### Files, terminal and recovery

The file editor, terminal, Settings, Customize, Task memory and Jobs open in dialogs over the workspace. Closing a dialog leaves the chat layout and scroll position unchanged. Saves, job completions and local errors appear as dismissible notifications.

Select a PDF up to 32 MiB in **Files** or follow its link in chat to preview it. Use the viewer toolbar to navigate pages or zoom. Closing the preview keeps your unsaved text draft intact. Reopen the PDF to see changes made on disk.

Open a UTF-8 file up to 3 MiB under **Files**. The editor detects syntax and offers a language selector, word wrap, find and replace (`Ctrl+F`), and go to line (`Alt+G`). Use the editor toolbar to add a selection or path and return to chat. Save with `Ctrl+S`. Close the dialog to keep your draft in memory. Click the filename in the top bar to resume. A dot marks unsaved edits. When you reopen a saved file, the editor picks up external changes. If another process changed the file, copy any unsaved changes before reloading.

Open the integrated terminal from the top bar. **Add output to chat** copies the retained terminal buffer, including up to 4,000 scrollback lines. Select text to copy only the selection. Check for secrets before sending. Closing the dialog keeps the shell running. Reopen it from the highlighted terminal button. Choose **End shell** to stop it. Changing folders or quitting also stops the shell.

Use Git for recovery. Commit important work before an editing task, and review `git status --short`, `git diff` and `git diff --cached` afterward. Inspect new files separately. Editing, reopening or deleting a conversation does not roll back files.

## Customize

Open **Customize** with `Ctrl+.` between turns. **Global** entries apply across folders. **Workspace** entries apply to the selected folder. New profiles include two MCP servers, one assistant rule and three skills. There are no bundled workflows. Create your own under **Customize → Workflows**.

| Entry                             | Purpose                                                                 | Example                                                                               |
| --------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| MCP · `ssh`                       | Remote commands, jobs and SFTP in Act.                                  | “Check uptime on staging via SSH.”                                                    |
| MCP · `typst`                     | Create a template and compile a local PDF in Act.                       | “Compile handover.md.”                                                                |
| Rule · `assistant`                | Concise, evidence-based answers and confidential handling.              | Adapt it to your team's conventions.                                                  |
| Skill · `code-review`             | Review correctness, regression tests and documented defensive controls. | `/skill code-review Review src/parser.ts`                                             |
| Skill · `code-conformity`         | Check shared and language-specific coding styles against source files.  | `/skill code-conformity Check src/ against our style guide`                           |
| Skill · `technical-documentation` | Draft a controlled procedure, specification or verification report.     | `/skill technical-documentation Draft a handover procedure from the approved runbook` |

The [bundled defaults](extensions/README.md) are installed once per version. You can edit, disable or delete them. Changes survive restarts of that version.

### Standards and technical documents

For a style review, try `/skill code-conformity Check src/ and cite each rule.` The read-only `coding_style` tool lists the guides and loads general guidance alongside the selected language. General, C and C++ starter guides are included. Put additional Markdown files such as `python.md` under `.cline/skills/code-conformity/styles/` in a workspace. See [adding team guides](extensions/README.md#coding-styles) for global distribution.

For a PDF, switch to **Act** and try `/skill technical-documentation Create a handover procedure with a process figure and a printable form.` The assistant uses the bundled Typst MCP to create an editable [Markdown example](extensions/mcp/typst/template.md), edit the source and compile it offline. The template includes a flow diagram, bar chart, evidence table, checkboxes and writing lines. [View the syntax](extensions/README.md#typst). Each successful build creates a new file, such as `handover.pdf` then `handover-2.pdf`. Check the returned file and replace illustrative data before distribution.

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
- Select a row in **Agent activity** to inspect the assignment, tool calls, time, report and reported token usage. **Stop agent** cancels just that assignment. The parent and siblings continue. File citations open over the inspector. Close the editor to return to the report.
- If a model request fails, check the assignment for retry progress, the HTTP status and any short reason the provider supplied. Token counts are cumulative across requests in the assignment. They do not measure the size of the last request.
- Children read task memory. The parent combines their findings and makes notebook updates.
- The inspector keeps previews of the latest 32 tool calls per agent while the conversation is open. Reopening restores assignments and final reports from the parent transcript. Each run uses additional model requests. Its usage appears separately from the parent context gauge.

### MCP servers

The app registers the bundled `ssh` and `typst` servers as local commands. Use **Customize → MCP servers** to edit, disable or delete them. **Test connection** lists their tools. Testing `ssh` does not contact a remote host.

For SSH, verify the host key independently and connect once in a terminal. OpenSSH uses your config, agent and keys. Configure password login or a specific identity in the server's environment variables. See [SSH setup](extensions/README.md#ssh) and [tool examples and limits](extensions/README.md#ssh-tools).

In **Act**, use `ssh_exec` for foreground commands, `ssh_files` for SFTP and `ssh_job_start` with `ssh_job` for longer operations. Manage remote jobs in the same conversation. Check the remote state before retrying a cancelled or timed-out operation. The command can still be running.

Review each command and transfer. **Auto-approve all** allows remote changes without prompting. Commands and results can reach your model provider. Keep secrets out of both.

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

Settings and history live in the per-user Electron profile, normally `%APPDATA%\ClineGUI` on Windows and `~/.config/ClineGUI` on Ubuntu. Close the app before backing up this directory. Keep it private. When available, Electron safeStorage encrypts saved API keys, custom header values and MCP secrets. The app does not load connection credentials from the workspace's `.env`.

Prompts, code, paths, command output and tool results can be sent to the configured endpoint. Transcripts and command output can contain sensitive data. See [validation and known limits](docs/validation.md) for deployment checks and the [architecture guide](ARCHITECTURE.md) for process and storage details.
