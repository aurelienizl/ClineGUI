# ClineGUI roadmap

This document records future goals and acceptance criteria. See [the README](README.md) for available features and [the architecture guide](ARCHITECTURE.md) for current implementation details.

The desktop suite covers questions, streaming command output, profile overrides, context usage, compaction, rate limits, connection loss, cancellation during backoff, manual continuation and retries after approved edits. It also exercises MCP discovery and tool calls, rule context and workflow expansion. Further reliability checks should exercise worker crashes during a tool call, credential rotation and shutdown during a long operation. Verify completed work and unsaved edits after restarting.

## Product boundary

Use [Cline VS Code 4.1.28 at df56020](https://github.com/cline/cline/tree/df56020eed56a6f375e39f04746968d41d0b4df6/apps/vscode) as the behavior reference. Pin the runtime separately to @cline/sdk 0.2.2. Compare the [extension commands](https://github.com/cline/cline/blob/df56020eed56a6f375e39f04746968d41d0b4df6/apps/vscode/package.json), [UI](https://github.com/cline/cline/tree/df56020eed56a6f375e39f04746968d41d0b4df6/apps/vscode/webview-ui/src/components) and [host adapters](https://github.com/cline/cline/tree/df56020eed56a6f375e39f04746968d41d0b4df6/apps/vscode/src/sdk) during acceptance testing. Check whether each feature is reachable in that build. A component in the repository alone does not establish support.

Aim for equivalent local user workflows. Exclude Cline sign-in, cloud sessions, credits, billing, provider catalogs, alternate provider setup, local model management and account-dependent services. Keep local MCP and plugin management. Do not add scheduling, remote control or other SDK-only surfaces solely because the API exists.

Use Cline's OpenAI-compatible provider. Developers may point it at any compatible local or remote server. A generic OpenAPI description is insufficient. Verify streaming Chat Completions, tool calls, cancellation, context limits, model IDs, images, reasoning and usage reporting against representative servers. Show detected capabilities and allow manual configuration when discovery is unavailable.

## Target desktop layout

- A collapsible left rail switches between workspace files and searchable task history.
- Chat occupies the main area when starting a task. Keep Plan/Act, context controls, model and Stop near the composer. Show file edits, questions and command approvals inline with their consequences.
- Opening a file or reviewing a change creates a resizable editor beside chat. Use CodeMirror 6 with its merge view, loaded on demand. Support keyboard navigation, selection actions, find, save, undo and conflict detection.
- The bottom drawer shows command output and interactive terminals. Start with streamed command output. Load xterm.js and a packaged PTY only for interactive shells. Keep shell state visible when the drawer closes.
- Settings groups connection, permissions and appearance. Customize groups MCP servers, rules, skills and workflows. Support system themes, accessible focus and reduced motion.

## Feature coverage to prove

| Workflow                              | Reuse from Cline                                                 | Desktop responsibility and acceptance check                                                                                                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat and task management              | Sessions, events, usage, compaction, history                     | Stream answers, reasoning when exposed, follow-ups, queues, retry, cancel, resume, search, export and delete. Verify restart with a long task.                                                                                           |
| Plan, Act and permissions             | Modes, tool policies, hooks                                      | Switch modes mid-task, review actions and support granular auto-approval and YOLO. Verify behavior matches the extension across mode changes.                                                                                            |
| Context and commands                  | Prompt and attachment inputs, skills                             | File references, diagnostics, Git, selected text, quoted messages, slash commands and terminal output. Mention autocomplete and file and image uploads are deferred. Check exactly what reaches the model.                               |
| Read, search and edit                 | Built-in file tools, editor or apply_patch                       | File tree, open buffers, explain/improve selection, inline and side-by-side diffs, accept, revise, reject and undo. Prove rejection leaves disk unchanged.                                                                               |
| Commands and terminal                 | Command tool and interaction callbacks                           | Show cwd and command, stream output, accept input, stop process trees and attach output on both OSes. Verify shell behavior and Unicode paths.                                                                                           |
| Checkpoints and source control        | Checkpoint creation, compare and restore APIs                    | Review changes, restore, Git commit message generation and worktrees. Verify unrelated uncommitted changes survive.                                                                                                                      |
| Rules and extensibility               | Rules, skills, hooks, MCP, plugins and subagents where supported | Discover and manage local and workspace configuration, workflows, ignore rules, tool approvals, server state, subagent progress and cancellation. Verify marketplace availability without an account.                                    |
| Multi-root, notebooks and diagnostics | Workspace and context APIs                                       | Resolve ambiguous paths, support notebook cell generation, explain and improve, and supply diagnostics from available tools. Verify against the extension. A notebook kernel and a full language server suite are separate dependencies. |
| Web and browser                       | Built-in web fetch                                               | Verify interactive browser availability in the pinned extension. Fetch alone does not provide clicks, screenshots or navigation. If required, use an isolated browser session with explicit permissions.                                 |

These are acceptance targets. Track each command and setting as verified, missing, externally dependent or intentionally excluded before claiming parity. Support document formats the extension actually handles. Rich Office editing is outside this baseline.

## Target developer settings

- First launch opens an editable connection form. Add, duplicate, rename, test, switch or delete profiles. Each has a base URL, optional API key, custom headers, model IDs for Plan and Act, context and output limits, reasoning and capability settings. Support manual model entry even when listing models fails. Allow connecting without a key to servers that support it.
- Show the active endpoint and model. Keep the profile stable for an in-flight turn. Apply changes on the next turn, including subsequent summaries and subagents. If a resumed task references a missing profile, let the developer select another.
- Persist preferences in versioned per-user JSON. Allow import, export and reset through the GUI. Exclude credentials and sensitive headers from exports. Use Windows Credential Manager or Linux Secret Service when available and offer session-only keys. Missing keyring support must never require installation or elevation. Redact secrets in logs and diagnostics.
- Expose Cline review, auto-approval by tool category and YOLO directly. Map these settings to SDK options without an extra decision engine. [SDK permission guidance](https://docs.cline.bot/sdk/guides/permission-handling) describes implicit defaults. Test each choice with built-ins, newly discovered MCP tools and subagents. Only request review when the selected Cline behavior calls for it.
- Expose shell and working directory, terminal behavior, MCP servers, hooks, skills, rules, ignore files, workspace settings, language, shortcuts, theme, editor, notifications and accessibility in the GUI. No configuration file editing or admin console required. Workspace code, shell commands and plugins run with the developer's access.
- Keep application settings and history under the user profile. The release tree may be read-only. Exclude proprietary account integrations and product telemetry. Review dependency advisories, including the pinned simple-git chain, and inspect persisted artifacts for secrets.

## Delivery and performance

```text
ClineGUI-<version>-win-x64.exe
cline-gui_<version>_amd64.deb
SHA256SUMS
```

Build with electron-builder on native CI runners. Include third-party notices, sign Windows executables and publish checksums. Rebuild native PTY modules for the target Electron ABI and keep native executables outside ASAR. Bundle baseline helpers or declare Debian dependencies for Git and search. Project compilers, custom MCP servers and notebook kernels remain project dependencies.

### Installation and release checks

- **Windows 11** — use the portable target with asInvoker execution. Verify standard-user launch without installation or UAC elevation, including paths with spaces and non-ASCII characters.
- **Ubuntu Desktop 22.04, 24.04 and 26.04** — install the deb target through APT. Administrator authorization is limited to package installation, upgrades and removal. Inspect the generated [package scripts](https://github.com/electron-userland/electron-builder/blob/master/packages/app-builder-lib/templates/linux/after-install.tpl) and verify that the application-specific AppArmor profile matches the installed executable where [Ubuntu restricts user namespaces](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md). Check the ownership and mode of the Chromium helper where used. Never disable the sandbox or relax system-wide settings. Verify upgrades and removal handle package-owned files and profiles correctly.
- **Both** — launch from a standard account on clean machines, confirm the renderer is sandboxed and test offline startup, endpoint configuration, streaming, editing, terminal, checkpoints, preference persistence and relaunch. Check that the worker and its tools run as the developer. Keep all mutable data in the user profile. The application never requests elevation or retries a failed operation as administrator.

Provisional targets on a defined 4-core, 8 GB SSD reference machine, measured separately per OS:

| Measurement                                                     | Initial target                     |
| --------------------------------------------------------------- | ---------------------------------- |
| Cold launch to usable composer, p95                             | Under 2.5 seconds                  |
| Idle after first task, combined private memory across processes | Under 300 MiB                      |
| Input to paint during streaming, p95                            | Under 50 ms                        |
| Scroll a 10,000-message history                                 | At least 55 fps on a 60 Hz display |

Measure compressed and installed size per OS and report idle CPU. Virtualize long transcripts, paginate history, bound terminal buffers and lazy-load expensive views. Profile before adding caching, extra workers or custom bundling. These budgets remain unmeasured.

## Release milestones

1. **Prove the risky assumptions.** Package a minimal window and local Core worker for both systems. Test the real endpoint, credential isolation, approval denial, one accepted edit, cancellation, restart and checkpoint restore. Record startup, memory and package size. Profile any missed budgets.
2. **Complete the daily workflow.** Build chat, history, file context, editor, diff review, terminal, modes and settings. Test with disposable repositories and mock streaming responses.
3. **Close extension gaps.** Walk the pinned extension command by command, including notebook actions, worktrees, MCP, rules, hooks, subagents and multi-root behavior. Document every exception.
4. **Qualify both packages.** Run clean-machine, performance, accessibility, offline, credential leakage and dependency checks against the portable Windows executable and installed Ubuntu package. Require a real endpoint smoke test and signed artifacts before deployment.
