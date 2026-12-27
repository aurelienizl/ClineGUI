# ClineGUI release validation

This checklist covers one developer working in a local repository with OpenAI Responses or Chat Completions. Use a disposable workspace and record results for each target environment. See the [user guide](../README.md), [development guide](../CONTRIBUTING.md) and [release notes](releases/2.2.0.md).

## Daily workflow

| Task                      | Expected behavior                                                                                                                                                                 | Scope                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Understand a project      | Use Plan to find symbols and read files. Confirm SSH and local command tools are absent.                                                                                          | One selected folder. The model sees saved files through tools. Add unsaved selections explicitly.  |
| Diagnose a service        | In Act, ask for a service status check on a disposable Linux host and service. Check the target and command before approval.                                                      | Requires a known host key and noninteractive SSH authentication. Reject changes during diagnosis.  |
| Review a change           | Load `/skill code-review` and `/skill code-conformity` on a disposable mixed-language project. List coding styles, load C++ and verify both scopes, citations and missing guides. | Use synthetic standards and compare Plan and Act.                                                  |
| Compile a document        | Use `/skill technical-documentation` in Act. Compile twice and inspect both pages, diagrams, tables, writing lines and checkboxes.                                                | Both PDFs remain intact. Check invalid paths, imports and line-specific repair hints.              |
| Protect credentials       | Use fake credentials only. Check that direct reads of `.env` fail and recognized test values stay out of model messages.                                                          | Inspect parent and child requests on the local model fixture.                                      |
| Test a change             | Inspect a proposed test command and compare its output with an independent run in the terminal.                                                                                   | The host supplies the project's toolchain. The interactive terminal has its own shell state.       |
| Customize workflows       | Create and run a workflow on two files. Import a workspace Markdown command and verify argument substitution.                                                                     | Custom workflows survive restarts.                                                                 |
| Delegate tasks            | Approve a subagent, review a child command and stop an active child. Reopen a finished task and inspect its report.                                                               | Child tool permissions follow the current mode. Background jobs can outlive a turn.                |
| Resume long tasks         | Check usage, trigger compaction and reopen a task. Verify the enabled rules, loaded skills, latest workflow and MCP tools.                                                        | History shows up to 500 recent SDK sessions before folder filtering.                               |
| Customize the environment | Override a global server for one workspace. Verify another workspace still uses the global entry. Restart after editing or deleting a starter.                                    | Files live in the global library or the workspace. Server registrations stay in the local profile. |
| Revise a prompt           | Edit a middle prompt, cancel, then resend and reopen the same task. Check the draft and retained context.                                                                         | Later messages are replaced. Earlier file changes remain on disk.                                  |
| Recover from failures     | Try an unavailable model. Fix the connection and click Retry. Check the draft and prior tool results.                                                                             | Stopping a task cannot undo completed actions.                                                     |

### Task continuity

- Keep an unsaved text edit, preview a generated PDF from Files and from chat, check zoom and page navigation, then close and resume the text edit. Verify a malformed PDF shows an error.

- Ask the model to append Markdown with a blank section and update one named section with a heading in its text. Check the next section and fenced examples stay intact.
- Simulate a delegated request returning HTTP 503 with a nested provider message. Confirm the assignment shows retries, preserves the reason after reopening, and masks credentials.
- Open the Task memory dialog. Set instructions, add Markdown headings and save. Close the dialog, approve a model edit, undo it through History and confirm variables stay unchanged. Check Plan can read the change. Verify the instructions and notebook survive compaction and restart. A new task starts empty.
- Set `HOST` and use `{{HOST}}` in a job. Verify the resolved command appears before approval. Change the variable and verify the next call sees the new value. Ensure an unknown variable stops the call.
- With a disposable profile only, verify settings, history and global edits survive a same-version restart. Change or remove the version marker and restart. Check that the profile resets, the bundled defaults return and workspace files remain intact.
- With a local test endpoint, redirect discovery and chat to a second listener. Verify it receives no request. Check that the OpenAI host requires HTTPS and credentials.
- Exercise both API formats with a streamed tool request. Check that switching formats clears draft credentials. Dismiss the editor with an unsaved change and the terminal with a running command. Toggle the theme and reopen each dialog. Verify the draft, shell and chat viewport survive. Dismiss a notification and retry a failed turn.
- Page through UTF-8 output with a multibyte character across an 8 KiB boundary. Check Next, Previous and Latest. Delete one of two results, then reopen its chat link. Verify the viewer reports that the result is unavailable and lets you select the other result.
- Start a local background job, run a second turn, read an output range and stop the job. Reopen to check saved output. Delete the conversation and check the profile for cleanup.
- Run a long command in a disposable SSH session. Check incremental reads and verify the remote state after cancellation. Try a stale file revision and confirm the server rejects the replacement.

## Known boundaries

- PDF preview accepts workspace PDFs up to 32 MiB.
- Single workspace, active turn, text editor and interactive terminal. The editor supports one UTF-8 file up to 3 MiB. One workspace per window.
- Code search, file reads, commands and test output provide codebase context. No persistent language server diagnostics, browser automation, rich attachments or peer-to-peer agent teams.
- Connection profiles use OpenAI Responses or Chat Completions. No proprietary accounts, hosted sessions, billing, provider catalog or interactive MCP OAuth flow.
- Tool behavior, reasoning, usage and context capacity depend on the endpoint and selected model. Review the [configuration guide](../README.md#connect-and-work).

## Automated coverage

- The Linux job checks formatting, types, unit and integration tests and Electron workflows. It repeats the desktop scenarios on the APT-installed Debian package in an Ubuntu 24.04 container. The test user has no administrator privileges.
- The Windows Server 2025 job installs the EXE in the user profile, checks the privilege manifest and runs a conversation, a workflow, both installed stdio MCP servers including a PDF build and preview, prompt editing, manual recovery and a PowerShell command.
- Both jobs run the SSH MCP against a loopback SSH server using system OpenSSH. Coverage includes alias, key and password login, destination binding, changed host keys, exit codes, output limits, timeouts, named shells, SFTP conflicts, transfers and background job cancellation. Linux also checks ProxyJump and a Unix agent socket.
- The Linux Electron suite uses a scripted model to check delegated requests, headers, child tools and approvals, two reports in one turn, per-agent cancellation while waiting for approval or running a tool, whole-turn cancellation and history. The Windows installed app also exercises a delegated request.
- Each desktop test uses a loopback model server. CI makes no calls to the company endpoint.

## Delivery and performance

1. Run the [automated checks](../CONTRIBUTING.md#development) on a clean dependency installation. Inspect the production audit, build advisories and third-party notices. Run the opt-in live tests against a representative model.
2. Install both packages on clean pilot machines. Verify ordinary-user Windows 11 installation without elevation and Ubuntu installation through APT. Check sandboxed launch, credential storage, updates, removal and paths containing spaces or accented characters. Hosted Windows Server and container tests cover only part of this matrix.
3. Exercise the tasks above on a disposable copy of a representative repository. Include a large workspace, a long conversation, a connection interruption and a restart. Confirm saved profiles, edits and deletions survive a same-version restart.
4. Measure startup, idle memory, typing latency during streaming and scrolling on company hardware. Record OS, CPU, RAM, workspace size and model. No performance guarantee has been established.
5. The GitHub installers are unsigned. Follow the company signing process where required and verify the checksums of the files you distribute. Keep the prior installer and a backup of pilot data for rollback.
