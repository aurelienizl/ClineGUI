---
name: typst
description: Write, debug and compile native Typst (.typ) documents to PDF, PNG or SVG with the bundled offline compiler.
---

In Plan outline the document and checks. In Act use the editor for source and run_commands for the CLI. Work offline. Use local files, bundled fonts and relative imports. Never install, update or fetch packages. Check existing imports before building. If dependencies are missing, use a local alternative or report the gap.

Run the bundled executable directly from the workspace. Quote paths and select a fresh output name unless revising that output. Replace the sample filenames.

- Linux shell: `"$CLINE_DIR/skills/typst/typst" compile --ignore-system-fonts --root . "report.typ" "report.pdf"`
- Windows PowerShell: `& "$env:CLINE_DIR\skills\typst\typst.exe" compile --ignore-system-fonts --root . "report.typ" "report.pdf"`
- Windows cmd: `"%CLINE_DIR%\skills\typst\typst.exe" compile --ignore-system-fonts --root . "report.typ" "report.pdf"`

Use the smallest project root containing the source and assets. Use `compile --help` for options. For a first-page preview use `compile --ignore-system-fonts --pages 1 report.typ preview.png`. No MCP connection is needed to compile.

For a diagram, use the d2 skill to render a local PNG, then add `#image("system.png", width: 100%)`.

For an A4 engineering report, optionally copy `skills/typst/assets/template.typ` from CLINE_DIR into a fresh workspace file. Replace sample data, preserve revision history and keep approvals pending until verified.

Start with native markup. Use `#` to enter code, `[...]` for content and `(...)` for arguments. Inside code use function names without another `#`.

```typ
#set page(paper: "a4", numbering: "1")
= Verification <checks>
#table(
  columns: (1fr, 2fr),
  table.header([Check], [Result]),
  [Review], [Pending],
)
```

For unfamiliar syntax optionally call `typst__search` with `{"query":"table.header"}` then `typst__read` with an exact returned ID. Examples may refer to assets you must supply locally.

Use compiler diagnostics to fix errors at the reported position, retry and review warnings. Verify the artifact and link source and output using workspace-relative links. State any layout checks still pending.
