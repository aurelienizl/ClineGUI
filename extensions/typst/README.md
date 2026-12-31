# Typst

The installed extension requires no Python, Node.js, Go, package manager or system Typst installation. ClineGUI puts the bundled `cli` directory on the runtime PATH. Run `typst compile report.typ report.pdf` on Windows or Linux.

The [skill](SKILL.md) runs the standalone compiler through normal Act command approvals. The optional [A4 template](assets/template.typ) lives beside the installed skill under `assets/`. The CLI can overwrite outputs and attempt downloads for missing preview packages. Use fresh output names, local assets and local imports. Host policy controls network isolation.

The [MCP server](mcp/main.go) embeds a text snapshot of the [reference, guides and tutorials](https://typst.app/docs/). Search with `{"query":"table.header"}` and pass an exact result to read, e.g. `{"id":"model/table#definitions-header"}`. Disabling the server leaves compilation available.

## Release maintenance

- [build.mjs](build.mjs) pins the [Typst 0.15.1](https://github.com/typst/typst/releases/tag/v0.15.1) x64 archives and SHA-256 digests. Linux builders need xz-utils and 7z for Windows archives. Windows builders use system tar.
- Run `node build.mjs preload` from the parent directory to cache both archives in `EXTENSION_BUILD_CACHE` or `~/.cache/clinegui`. Builds verify the archives and ship the compiler license and notices.
- To update the documentation, match the version in the server, compiler hook, notice and [refresh script](mcp/docs.mjs). While the official site serves that version, run `node mcp/docs.mjs` from this directory with Node 24. Review and commit the regenerated archive and notice. Ordinary builds use the checked-in snapshot.
- Run `node --test extensions/typst/test.mjs` from the repository root to exercise the installed CLI and documentation tools.
