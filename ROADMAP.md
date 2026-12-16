# ClineGUI v1 release review

The acceptance target is one developer working in a local repository with a chosen OpenAI-compatible endpoint. The reference workflows are [OpenCode's coding tools](https://opencode.ai/docs/tools/) and [Cline's VS Code extension](https://github.com/cline/cline/tree/df56020eed56a6f375e39f04746968d41d0b4df6/apps/vscode). ClineGUI uses the local Cline SDK 0.2.2. This review covers the daily coding workflow. It makes no claim of complete product parity.

## What to verify during the pilot

| Task                      | Expected behavior                                                                                                                              | Scope                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Understand a project      | Use Plan to find symbols, read files, map directories and trace a feature with `/skill trace-code`.                                            | One selected folder. The model sees saved files through tools. Add unsaved selections explicitly.  |
| Diagnose and edit         | Switch to Act in the same conversation. Ask for a fix with `/skill debug-failure`. Inspect the edit and approve or reject it.                  | Edits affect disk. The editor checks for conflicting changes when saving.                          |
| Test a change             | Use `/skill test-design`, inspect a proposed test command and compare its output with an independent run in the terminal.                      | The host supplies the project's toolchain. The interactive terminal has its own shell state.       |
| Review work               | Run `/workflow review-changes` in Plan. Compare findings with `git status`, `git diff` and `git diff --cached`.                                | Git manages history and recovery. No automatic snapshots or in-app rollback.                       |
| Resume long tasks         | Check usage, trigger compaction and reopen a task. Verify the enabled rules, loaded skills, latest workflow and MCP tools.                     | History shows up to 500 recent SDK sessions before folder filtering.                               |
| Customize the environment | Override a global server for one workspace. Verify another workspace still uses the global entry. Restart after editing or deleting a starter. | Files live in the global library or the workspace. Server registrations stay in the local profile. |
| Revise a prompt           | Edit a middle prompt, cancel, then resend and reopen the same task. Check the draft and retained context.                                      | Later messages are replaced. Earlier file changes remain on disk.                                  |
| Recover from failures     | Try an unavailable model. Fix the connection and click Retry. Check the draft and prior tool results.                                          | Stopping a task cannot undo completed actions.                                                     |

## Known boundaries

- Single workspace, active turn, text editor and interactive terminal. The editor supports one UTF-8 file up to 3 MiB. No multi-root or notebook interface.
- Code search, file reads, commands and test output provide codebase context. No persistent language server diagnostics, browser automation, rich attachments or multi-agent orchestration.
- Connection profiles use OpenAI-compatible Chat Completions. No proprietary accounts, hosted sessions, billing, provider catalog or interactive MCP OAuth flow.
- Tool behavior, reasoning, usage and context capacity depend on the endpoint and selected model. Review the [configuration guide](README.md#connect-and-work).

## Delivery and performance

1. Run the [automated checks](README.md#development) on a clean dependency installation. Inspect the production audit, build advisories and third-party notices. Run the opt-in live tests against a representative model.
2. Install both packages on clean pilot machines. Verify ordinary-user Windows 11 installation without elevation and Ubuntu installation through APT. Check sandboxed launch, credential storage, updates, removal and paths containing spaces or accented characters. Hosted Windows Server and container tests cover only part of this matrix.
3. Exercise the tasks above on a disposable copy of a representative repository. Include a large workspace, a long conversation, a connection interruption and a restart. Confirm existing profiles and developer customizations survive upgrades.
4. Measure startup, idle memory, typing latency during streaming and scrolling on company hardware. Record OS, CPU, RAM, workspace size and model. No performance guarantee has been established.
5. Sign the approved build, verify checksums and distribute it through the company's normal software channel. Keep the prior installer and a backup of pilot data for rollback.
