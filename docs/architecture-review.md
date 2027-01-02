# ClineGUI v2.5.0 architecture review

**Decision.** Keep Electron, Svelte, the existing worker and ClineCore. The current design fits a single engineer using one workspace. I recommend a controlled pilot with trusted projects, approved endpoints and recoverable test data. Before routine corporate deployment, prioritize data continuity, workspace checks and proof of offline operation on the target machines.

This is a review of [a790194](https://github.com/aurelienizl/ClineGUI/tree/a790194), covering application code, bundled extensions, build and release scripts, tests and operator documentation. The [architecture guide](../ARCHITECTURE.md) describes shipped behavior. Changes below are proposals. This review includes no live customer endpoint, destructive crash experiment, penetration test or fleet benchmark.

## What the evidence supports

| Area                       | Assessment                   | Evidence and limit                                                                                                                                                                                                                                                                                            |
| -------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Day-to-day engineering     | Ready for a supervised pilot | [Desktop scenarios](../test-desktop/app.mjs) exercise real Electron, local tools, approvals, retries and recovery with scripted model responses. They cannot establish accuracy on a particular small model.                                                                                                  |
| Packaging                  | Repeatable delivery          | [CI](https://github.com/aurelienizl/ClineGUI/actions/runs/53167349760) tested both installers. The [release workflow](https://github.com/aurelienizl/ClineGUI/actions/runs/53168656721) reused those builds and checked published bytes. Packages are unsigned. Windows exercises a smaller set of workflows. |
| Offline use                | Conditional                  | Bundled tools run locally. A model endpoint is still required for chat. Web tools, remote MCP, project commands and missing packages can require network access. Windows installation is per user. The Ubuntu DEB requires privileged provisioning.                                                           |
| Data continuity            | Main rollout concern         | Same-version restart and reset are tested. A different version deliberately removes local state. There is no automatic preservation or verified rollback of that state.                                                                                                                                       |
| Isolation and resource use | Needs deployment evidence    | The renderer has a narrow bridge. Local tools still have user permissions. Per-file limits exist, but total retained output and large-session latency have no established budget.                                                                                                                             |

**Size and coverage.** The 82 tracked files under `src/` contain 10,002 physical lines including styles and comments. UI accounts for 5,847, runtime 2,541, desktop 832 and shared contracts and helpers 782. Reproduce with `git ls-files src | xargs wc -l` on Linux. All 62 Node tests and the type check passed during review. The release ran 49 Linux desktop scenarios. Counts describe scope, not percentage coverage.

## Dependencies and ownership

A static scan of relative imports in all 77 TypeScript and Svelte files found only three directions across the four top-level source directories. The desktop, runtime and UI each import shared modules. No direct import crossed between those three layers. The two cycles found in shared code involve types only. [api.ts](../src/shared/api.ts) references customization and agent types, which reference `Header` and `Message` in return. TypeScript erases these references at build time.

Keep the directories. The important distinction inside `shared/` is which modules can run in a browser. `atomic-write.ts` and `instruction-path.ts` use Node, `model-fetch.ts` uses Electron, and `runtime.ts` describes private payloads. Add an import check if another renderer or entry point is introduced. Avoid a shared index that re-exports these modules to the UI.

## Before expanding the pilot

### 1. Separate upgrades from first-run setup

[loadSettings](../src/desktop/preferences.ts) removes settings, the Cline tree and Electron storage on any version mismatch, including rollback or a missing marker. [The existing test](../test-desktop/customization.mjs) confirms this is intentional. Writing the marker last makes setup retryable, but it cannot restore the previous data.

While resets are acceptable in development, use disposable profiles. For the first durable release, start with a single **profile schema version** independent of the app version. Keep packaged defaults separate from user edits. Install missing starters only on fresh setup or explicit restore so deleted and disabled entries stay that way. Re-resolve bundled server paths when installation locations change. For an unknown schema, preserve the original and offer recovery or an explicit reset. This does not require supporting every historical preview.

**Acceptance test.** Upgrade a populated disposable profile, interrupt initialization and restart. Verify settings, a disabled server, a deleted skill, task history, notebook revisions and saved output. Test downgrade refusal without deletion and keyring unavailability with re-entry.

### 2. Make session ownership consistent

[Main](../src/desktop/main.ts) checks the calling frame and command name. [History](../src/runtime/worker.ts) filters by folder and [prompt editing](../src/runtime/conversation.ts) checks the stored working directory. Ordinary message loading takes a session ID alone. Resume reads messages before any edit-specific check. Deletion calls `core.delete(session)` while task cleanup uses a folder/session pair. The app therefore relies on the renderer choosing a matching ID. This is a consistency gap in the application checks. No cross-workspace incident was observed.

Pass the canonical folder from main and check existing sessions against SDK metadata in one worker helper before reading, resuming, editing or deleting. Keep new, unstarted drafts separate. Validate sensitive IPC arguments at their handlers. TypeScript alone cannot validate runtime data.

**Acceptance test.** Use two disposable workspaces, switch between them and submit a stale selection. Each operation should reject it without changing either task. Cover a missing session and concurrent deletion.

### 3. Define the offline deployment contract

[Model networking](../src/shared/model-fetch.ts) uses Electron proxy settings. [MCP discovery](../src/runtime/servers.ts) starts enabled servers before individual tool approval. Plan can still contact a server. [Tool policies](../src/runtime/turn-config.ts) allow a web tool in Plan subject to approval. The workspace viewer checks real paths, while model tools and shell processes have different boundaries. Local preview and approved model image reads also have different data destinations.

For a disconnected pilot, provision a reachable local model, stage OS dependencies, use approved local servers, and test with external networking denied. If every user must install without elevation on Ubuntu, the current DEB fails that requirement. Validate an IT-installed image or evaluate a separate user-local distribution on supported machines. If centrally managed restrictions are required, apply them in main and worker before discovery and tool registration. Keep OS network controls independent of model instructions.

**Acceptance test.** Record outbound destinations while exercising discovery, both modes, a child task, compilation and preview on each target. Verify expected failure when the local model stops. Document which actions still work.

## Refactor in small steps

| Priority and location                                                                                             | Observed complexity or failure mode                                                                                                                                                                   | Smallest useful change and proof                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next · [worker](../src/runtime/worker.ts)                                                                         | Turn flags, secret values, request observer, approvals, child controllers and active store live at module scope. Abort during MCP startup can precede assignment of the session ID.                   | Group turn-owned state and cleanup in one local object. Keep Core, jobs and cached servers long-lived. Test Stop during slow discovery, failed startup, a pending approval and immediate restart. Check that late events cannot update the next turn.           |
| Next · [jobs](../src/runtime/jobs.ts) and [task store](../src/runtime/task-store.ts)                              | Each result is bounded, but a task can accumulate many results. The list reads metadata files sequentially. An interrupted record indicates lost tracking. Linux jobs run in detached process groups. | First test forced worker exit with a harmless child on both systems. Check actual process exit separately from UI state. Show retained bytes and provide explicit cleanup before adding automatic expiry. Test disk-full and incomplete metadata recovery.      |
| Next · [App.svelte](../src/ui/App.svelte)                                                                         | A 774-line coordinator handles streaming, tool row indexes, draft restoration, retry, navigation and popup state. Both event handling and send cleanup update the transcript.                         | Extract message transitions into a small Svelte state module. Keep DOM focus, keyboard handling and dialogs in the component. Replay event sequences for edit rejection, retry, child cancellation and interrupted compaction. Preserve existing desktop tests. |
| Next SDK change · [integration patch](../packaging/sdk-compat.mjs) and [delegation](../src/runtime/delegation.ts) | The patch matches a generated import. Parent and child tool construction differ, and event adaptation depends on SDK behavior.                                                                        | Keep the fail-fast patch until the pinned SDK no longer needs it. Add a table of expected tools and approvals by mode and parent/child role in tests. Verify request counts, image blocks and cancellation on a clean install.                                  |
| Measure first · [history](../src/runtime/worker.ts) and [thread](../src/ui/Thread.svelte)                         | The 500-session limit applies before folder filtering. Older tasks can disappear from the list. All loaded transcript rows render.                                                                    | Test more than 500 sessions across folders. Prefer SDK filtering or paging where available. Measure reopen time, scroll responsiveness and memory with image-heavy histories before introducing virtualization.                                                 |

## Suggested sequence

1. **First change.** Add the workspace ownership check and two-workspace regression tests. This is independent of the product decision on retaining profiles.
2. **Before real data becomes persistent.** Agree on a supported upgrade baseline and prove recovery with a disposable profile. In parallel, validate the target network and installation privileges. Resolve Ubuntu provisioning before promising installation without elevation.
3. **Before unattended jobs.** Test worker loss and resource cleanup. Use the results to guide the turn-state refactor. Keep the existing foreground-turn limit.
4. **As the UI changes.** Extract transcript handling behind tests. Reassess storage and rendering only after collecting the [pilot measurements](validation.md#delivery-and-performance).

## Opportunities that preserve a small codebase

- **Evaluate smaller models with repeatable tasks.** Extend the [live harness](../test-desktop/live.mjs) with an approved local HTTPS endpoint and disposable inputs. Its current modes cover text, coding and memory. Record first-attempt success, retries, tool calls and elapsed time for a Typst report, a D2 diagram, a PDF merge and a YAML query. Verify files independently. Record model ID and settings alongside the app version.
- **Keep extensions simple.** Start with Markdown for procedures. Add a pinned executable when local execution needs a missing capability. Add MCP for a structured service such as documentation search. Keep examples executable on both platforms. Review duplicate registration validation in [build](../extensions/build.mjs) and [desktop](../src/desktop/servers.ts) with shared test cases while preserving the standalone build.
- **Keep release evidence with the build.** Record target OS, approved model, offline checks, resource measurements, package hashes and rollback results using the [validation checklist](validation.md). Include bundled native tools and renderer libraries in dependency reviews. The production npm audit alone excludes some shipped code.

Revisit the single-worker design if simultaneous independent workspaces become a requirement. Revisit file-backed storage if measured lookup or retention costs justify it. Neither change is needed to address the upgrade and session issues above.
