---
name: technical-documentation
description: Always use the bundled Typst MCP to create or revise a document or PDF. Includes industrial reports, procedures, specifications, diagrams and printable forms.
---

# Create a document with the Typst MCP

Always use the Typst MCP for document and PDF generation. In Plan give an outline and ask to switch to Act. If the tools are missing, ask the user to enable typst in Customize → MCP servers. Do not install software, write conversion scripts, or run a compiler from the shell.

## Follow one source from start to finish

1. Confirm purpose, audience, language and evidence. Check the notebook and requested sources. Ask only for blocking decisions. Keep unknown results and approvals pending. Exclude credentials, identities and raw logs.
2. **Create once.** Call `typst__typst_init` with `{"path":"report.md"}`. Choose a new workspace-relative name in an existing folder. The result includes the complete example. For a revision, skip initialization and use `read_files` on the existing source.
3. **Edit that file** with `editor`. Replace the title, document ID, revision, date, classification and example content. Keep applicable control, change history and review roles. For procedures give steps, expected outcomes, stop conditions and recovery. For reports or specifications map requirements to criteria, evidence, status and limitations. Cite sources by document ID, revision and section.
4. **Compile** with `typst__typst_compile` and `{"path":"report.md"}`. Pass the same source, never the PDF. For an editable source only, finish after editing. On a build error fix the indicated line and retry compilation. Never restart initialization. If still blocked, return the source and explain what failed.
5. **Deliver** the exact returned PDF and source links, e.g. [PDF](report-2.pdf) and [Source](report.md). Check for leftover examples, missing evidence and unresolved approvals. Distinguish a successful build from a visual review. Save paths and open decisions in the notebook.

## Copy these Markdown patterns

Use one `#` title, `##` sections, `###` subsections, paragraphs, bullets, numbered steps and pipe tables. Give every table row the same number of cells, with outer pipes and a separator row. Put each directive on its own line outside code fences.

- **Process figure** — `@flow Review sequence | Inspect | Review | Decide`. Start with a caption and add 2–5 short steps separated by pipes.
- **Bar chart** — `@bars Checks (count) | Open=2 | Closed=8`. Give units in the caption and 1–8 labels with nonnegative numeric values. Use verified data only.
- **Printable form** — `@field Equipment ID` draws a writing line. Use `- [ ] Inspection complete` for an empty box and `- [x] Reviewed` only for confirmed checks. These are paper forms.
- **Page break** — `@page` starts the next page, useful before a form.

Remove unused examples. Avoid HTML, inline formatting, external assets and packages. Use self-contained native `.typ` only for existing Typst sources or explicit requests.
