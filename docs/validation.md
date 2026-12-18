# ClineGUI release validation

This checklist covers one developer working in a local repository with an OpenAI-compatible endpoint. Use a disposable workspace and record results for each target environment. See the [user guide](../README.md), [development guide](../CONTRIBUTING.md) and [release notes](releases/1.3.0.md).

## Daily workflow

| Task                      | Expected behavior                                                                                                                              | Scope                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Understand a project      | Use Plan to find symbols and read files. Confirm SSH and local command tools are absent.                                                       | One selected folder. The model sees saved files through tools. Add unsaved selections explicitly.  |
| Diagnose a service        | In Act, use `/skill systemd-service` with a disposable Linux host and service. Check the target and command before approval.                   | Requires a known host key and noninteractive SSH authentication. Reject changes during diagnosis.  |
| Test a change             | Inspect a proposed test command and compare its output with an independent run in the terminal.                                                | The host supplies the project's toolchain. The interactive terminal has its own shell state.       |
| Customize workflows       | Verify a new profile has no workflows. Add one, invoke it with `/workflow` and confirm the model receives it.                                  | Custom workflows survive restarts.                                                                 |
| Resume long tasks         | Check usage, trigger compaction and reopen a task. Verify the enabled rules, loaded skills, latest workflow and MCP tools.                     | History shows up to 500 recent SDK sessions before folder filtering.                               |
| Customize the environment | Override a global server for one workspace. Verify another workspace still uses the global entry. Restart after editing or deleting a starter. | Files live in the global library or the workspace. Server registrations stay in the local profile. |
| Revise a prompt           | Edit a middle prompt, cancel, then resend and reopen the same task. Check the draft and retained context.                                      | Later messages are replaced. Earlier file changes remain on disk.                                  |
| Recover from failures     | Try an unavailable model. Fix the connection and click Retry. Check the draft and prior tool results.                                          | Stopping a task cannot undo completed actions.                                                     |

### Task continuity

- Set instructions, add Markdown headings and pin a response. Approve a model edit and check Plan can read the change. Verify the instructions and notebook survive compaction and restart. A new task starts empty.
- Set `HOST` and use `{{HOST}}` in a job. Verify the resolved command appears before approval. Change the variable and verify the next call sees the new value. Ensure missing variables and secret references in shell commands stop the call.
- Add an SSH password for a loopback test account. Check that the secret reference works with the exact login and port. Change the host and verify the reference is rejected. Inspect requests, approvals, history and notes for the test password. Restart with and without secure storage and verify saved and unavailable states.
- Page through UTF-8 output with a multibyte character across an 8 KiB boundary. Check Next, Previous and Latest. Delete one of two results, then reopen its chat link. Verify the viewer reports that the result is unavailable and lets you select the other result.
- Start a local background job, run a second turn, read an output range and stop the job. Reopen to check saved output. Delete the conversation and check the profile for cleanup.
- Run a long command in a disposable SSH session. Check incremental reads and verify the remote state after cancellation. Try a stale file revision and confirm the server rejects the replacement.

## Known boundaries

- Single workspace, active turn, text editor and interactive terminal. The editor supports one UTF-8 file up to 3 MiB. One workspace per window.
- Code search, file reads, commands and test output provide codebase context. No persistent language server diagnostics, browser automation, rich attachments or multi-agent orchestration.
- Connection profiles use OpenAI-compatible Chat Completions. No proprietary accounts, hosted sessions, billing, provider catalog or interactive MCP OAuth flow.
- Tool behavior, reasoning, usage and context capacity depend on the endpoint and selected model. Review the [configuration guide](../README.md#connect-and-work).

## Automated coverage

- The Linux job checks formatting, types, unit and integration tests and Electron workflows. It repeats the desktop scenarios on the APT-installed Debian package in an Ubuntu 24.04 container. The test user has no administrator privileges.
- The Windows Server 2025 job installs the EXE in the user profile, checks the privilege manifest and runs a conversation, a workflow, the installed stdio MCP server, prompt editing, manual recovery and a PowerShell command.
- Both jobs run the SSH MCP against a loopback SSH server with an empty PATH. They exercise aliases, key authentication, a jump host, changed host keys, exit codes, output limits, timeouts, connection reuse, named shell framing, SFTP conflicts, transfers and background job cancellation. The Unix socket agent test runs on Linux.
- Each desktop test uses a loopback model server. CI makes no calls to the company endpoint.

## Delivery and performance

1. Run the [automated checks](../CONTRIBUTING.md#development) on a clean dependency installation. Inspect the production audit, build advisories and third-party notices. Run the opt-in live tests against a representative model.
2. Install both packages on clean pilot machines. Verify ordinary-user Windows 11 installation without elevation and Ubuntu installation through APT. Check sandboxed launch, credential storage, updates, removal and paths containing spaces or accented characters. Hosted Windows Server and container tests cover only part of this matrix.
3. Exercise the tasks above on a disposable copy of a representative repository. Include a large workspace, a long conversation, a connection interruption and a restart. Confirm saved profiles, edits and deletions survive a restart and the addition of a new extension.
4. Measure startup, idle memory, typing latency during streaming and scrolling on company hardware. Record OS, CPU, RAM, workspace size and model. No performance guarantee has been established.
5. The GitHub installers are unsigned. Follow the company signing process where required and verify the checksums of the files you distribute. Keep the prior installer and a backup of pilot data for rollback.
