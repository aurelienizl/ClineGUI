# ClineGUI extension standard

One directory owns one feature. The directory name identifies its skill, MCP server, rule and workflow. The builder discovers features automatically. There is no registry. The four bundled skills invoke native executables directly through `run_commands` in Act. Only Typst adds an optional documentation server.

| Skill                     | Pinned release                                                  | Local use                                              |
| ------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| [d2](d2/SKILL.md)         | [0.12.1](https://github.com/d2lang/d2/releases/tag/v0.12.1)     | Editable diagrams, SVG and PNG                         |
| [pdfcpu](pdfcpu/SKILL.md) | [0.16.4](https://github.com/pdfcpu/pdfcpu/releases/tag/v0.16.4) | PDF inspection, page selection, merging and validation |
| [typst](typst/README.md)  | [0.15.1](https://github.com/typst/typst/releases/tag/v0.15.1)   | Typesetting and PDF generation                         |
| [yq](yq/SKILL.md)         | [4.55.1](https://github.com/mikefarah/yq/releases/tag/v4.55.1)  | Structured data queries and conversion                 |

Keep each skill short. Give one command that works on Linux and PowerShell using the executable name and quoted file paths, a small input and a check for success. For reports, render D2 as PNG to preserve labels independently of SVG font support.

## Choose the smallest integration

| Need                                    | Start with                                             | Example                             |
| --------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| Repeatable prompt or working convention | Workflow or rule                                       | Review a change against a checklist |
| Guidance for tools already available    | Skill, optionally with local assets                    | Explain how to run a project build  |
| Missing offline capability              | Skill plus a verified standalone CLI for each platform | Render diagrams with D2             |
| Structured service or lookup            | MCP server with narrow tools and explicit permissions  | Search the bundled Typst reference  |

Test CLI examples in both shells using only bundled commands on PATH. The interactive terminal has its own environment. An enabled MCP server can start during discovery even when the model never calls a tool. Keep compilation and other independent CLI operations usable with the server disabled.

## Add a feature

Create `extensions/audit/SKILL.md` with the following content.

```md
---
name: audit
description: Check a report against its local evidence.
---

List each claim, its source and any missing evidence.
```

Build for the target platform. A fresh profile can now use `/skill audit`. Remove the directory and rebuild to drop it from future bundles. Existing profiles keep their installed files on a same-version restart. Use a disposable profile for installation tests.

## Directory contract

Use a unique, case-insensitive directory name containing only ASCII letters, digits, hyphens and underscores. Prefer lowercase. Reserve `dist`, `internal` and `node_modules`. Hidden directories are ignored. Each component is optional. Include at least one capability.

| Path inside a feature | Purpose                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `SKILL.md`            | Skill instructions with matching name and a short description in YAML front matter.                                        |
| `assets/`             | Local resources copied recursively beside the installed skill. Requires `SKILL.md`. Hidden files and symlinks are skipped. |
| `rule.md`             | Global default rule, installed as `rules/<name>.md`.                                                                       |
| `workflow.md`         | Slash workflow, installed as `workflows/<name>.md`.                                                                        |
| `mcp/server.json`     | One MCP registration. Required when `mcp/` exists.                                                                         |
| `mcp/main.go`         | Entry point for a bundled native stdio server.                                                                             |
| `mcp/NOTICE.txt`      | Attribution copied to `licenses/<name>.txt`.                                                                               |
| `build.mjs`           | Trusted build-time hooks for additional resources and third-party binaries.                                                |
| `test.mjs`            | Feature tests using Node's test runner.                                                                                    |
| `README.md`           | Maintenance notes, licensing and feature-specific setup.                                                                   |

Only explicit runtime inputs and build outputs ship. Keep test fixtures, scripts and source code outside `assets/`. Bundle all runtime dependencies. Use standalone binaries and local assets. The default workflow must work offline as a standard user without interpreters, package managers, system fonts or third-party programs on PATH. Keep development tools and secrets out of the bundle.

## MCP

For a bundled server, use this form in `mcp/server.json`.

```json
{
  "type": "stdio",
  "target": "./bin/audit-mcp",
  "timeout": 30
}
```

Choose a unique binary name without a suffix. The builder compiles the feature's `mcp/` Go package for x64 with CGO disabled and adds `.exe` on Windows. Use the shared [stdio implementation](internal/mcp/stdio.go) and root Go module. Mark only genuinely read-only tools with `readOnlyHint` so they can appear in Plan. The model sees `<feature>__<tool>`.

Optional fields include `enabled` (defaults to true), `timeout` in positive whole seconds, `args` as a string array and absolute `cwd`. External stdio commands use an executable name or absolute path. Custom distributions can also register `streamableHttp` or `sse` with an HTTP(S) URL.

## Build hooks

For a GitHub release use [the shared release helper](internal/release.mjs). See [D2](d2/build.mjs) for an archive and [yq](yq/build.mjs) for raw executables. Each platform lists the asset name, SHA-256 digest and optional archive root. The helper caches downloads under `EXTENSION_BUILD_CACHE` (default `~/.cache/clinegui`), verifies cached and downloaded files and ships notices with a link to the tagged source. On upgrades verify both digests and refresh the license in the feature directory for raw executables.

For custom hooks, export either function when needed. The builder imports the module during discovery, so keep top-level code free of side effects.

```js
export async function preload() {
  // Populate the build cache for both platforms.
}

export async function build({ platform, skill, cli, licenses }) {
  // Stage verified resources for linux or windows.
}
```

Stage standalone commands under `cli`, using the command name and adding `.exe` on Windows. The runtime prepends this directory to PATH for commands and jobs. Keep MCP servers in `bin/` and editable instructions outside both executable directories.

`skill` is the absolute staging path for `instructions/skills/<name>/`. The builder copies the skill and assets before invoking the hook. Write generated skill files there and attribution under `licenses`, creating the latter as needed. Use platform-specific filenames, preserve Linux execute permissions and pin external artifacts by version and checksum. The builder collects staged files automatically. Hooks run on the build machine only.

## Build and verify

Use Node 24, Go 1.26+ and GNU Make. Run these commands from `extensions/`. The Linux Make targets also support the repository's Docker development wrapper.

```sh
go mod download
node build.mjs preload
make check
make linux windows
node --test */test.mjs ../test/starters.test.mjs
```

Prepare the caches on a connected build machine before an offline build. Linux builders need xz-utils and 7z for cross-building Windows bundles. Windows builders use system tar. Each Make target replaces only its own `dist/<platform>/`. The output contains `config.json` and the required `cli/`, `bin/`, `instructions/` and `licenses/` directories. Distribute the complete directory. The desktop installs instructions under the per-user `CLINE_DIR` and resolves bundled servers relative to the distribution.

Test a fresh installation, both target bundles, offline behavior and failure cases. Keep feature-specific tests with the feature and generic packaging tests in [test/starters.test.mjs](../test/starters.test.mjs).
