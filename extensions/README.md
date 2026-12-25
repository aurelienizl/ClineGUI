# Bundled extensions

Build either x64 bundle from the repository root with GNU Make, Go 1.26+ and Node 24. No npm dependencies are needed. On Linux, if Go or Node is missing, Make uses the repository's Docker development image.

```sh
cd extensions
make linux
make windows
```

Each target replaces only its own output. Copy the entire output directory to keep the relative paths in `config.json` valid.

| Output          | Binaries under `bin/`                       | Registration and instructions  |
| --------------- | ------------------------------------------- | ------------------------------ |
| `dist/linux/`   | `ssh-mcp`, `typst-mcp`, `typst`             | `config.json`, `instructions/` |
| `dist/windows/` | `ssh-mcp.exe`, `typst-mcp.exe`, `typst.exe` | `config.json`, `instructions/` |

The desktop [packaging commands](../CONTRIBUTING.md#packaging) run the matching Make target automatically.

## Adding extensions

Add files here and rebuild. The build discovers entries in these folders and generates the installer configuration automatically.

| Add        | Files                                                            |
| ---------- | ---------------------------------------------------------------- |
| MCP server | `mcp/<name>/server.json` and optional Go sources                 |
| Rule       | `rules/<name>.md`                                                |
| Skill      | `skills/<name>/SKILL.md` and any supporting files in that folder |
| Workflow   | `workflows/<name>.md`                                            |

Use names with letters, digits, hyphens or underscores. Use a unique name per category. Hidden files and symlinks are skipped. Keep credentials and unrelated files out of this directory.

## MCP servers

The folder name becomes the server name. For example, to register a Streamable HTTP endpoint, create `mcp/metrics/server.json` with the following content.

```json
{
  "type": "streamableHttp",
  "target": "https://metrics.example.com/mcp",
  "enabled": false
}
```

For SSE use `"type": "sse"`. For an executable on the user's PATH use `"type": "stdio"`, a command name as the target and an optional `args` array. The optional `cwd` is an absolute working directory. Servers default to enabled. Set `timeout` in whole seconds.

To ship a native executable, follow [ssh](mcp/ssh/server.json). Set the stdio target to `./bin/<binary-name>` without an extension. Place a Go `main` package with a `main.go` beside `server.json`. Make discovers each package, compiles it with CGO disabled and the build adds the Windows executable suffix when needed. Use a unique binary name. A sibling `NOTICE.txt` ships as `licenses/<name>.txt`. The first build downloads the dependencies pinned in `go.mod` and `go.sum`.

## Typst

The [bridge](mcp/typst/main.go) runs the adjacent [Typst 0.15.1 compiler](https://github.com/typst/typst/releases/tag/v0.15.1). At build time, `typst.mjs` downloads the x64 archive, verifies its SHA-256 digest and copies the binary, license and notices. No compiler download occurs at runtime. Linux builders need `xz-utils` and, for Windows archives, `7z`. Windows builders use the system tar. Run `node typst.mjs` to prefill both archives in `TYPST_BUILD_CACHE` or the default home cache under `.cache/clinegui`. The development image does this before offline tests.

The installed app passes the selected folder to the bundled bridge as `CLINEGUI_WORKSPACE`. When running the standalone bridge set that variable yourself. Both Act tools take a path relative to that folder, for example `{"path":"report.md"}`.

1. Call `typst_init` once for a new document. It creates the [A4 Markdown example](mcp/typst/template.md) and returns its content. For a revision, read the existing source instead.
2. Edit the same file. Replace sample data, remove unused sections and leave unverified decisions open. Use headings through level three, plain paragraphs, numbered steps, bullets and pipe tables. Include a header, separator and outer pipes. One physical line represents one table row.
3. Call `typst_compile` on the source. Fix any reported line and compile again. Use the actual PDF path in the result. Builds never overwrite an existing file.

Put each example on its own Markdown line. The [layout](mcp/typst/markdown.typ) draws figures directly, without images, packages or scripts.

| Element        | Markdown                                     | Behavior                                                                          |
| -------------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| Process figure | `@flow Release \| Check \| Approve \| Issue` | Caption followed by two to five steps                                             |
| Bar chart      | `@bars Checks \| Open=2 \| Closed=8`         | Caption followed by one to eight nonnegative numbers. The largest sets the scale. |
| Writing line   | `@field Equipment ID`                        | Labeled blank for handwriting                                                     |
| Checkbox       | `- [ ] Pending` or `- [x] Done`              | Printable box with an optional mark                                               |
| Page break     | `@page`                                      | Start the form or appendix on a fresh page                                        |

The PDF forms are for printing. Inline markup stays literal. For custom layouts initialize the [native template](mcp/typst/template.typ) using a `.typ` name. Markdown is inert data. Native Typst runs from stdin with an empty project root. Both paths use embedded fonts and isolated package paths. The limits are 2 MiB per regular source, 30 seconds per compilation and 32 MiB per PDF. Errors include fixed repair hints without echoing document contents.

## Coding styles

The read-only SDK tool `coding_style` lists language IDs with `{}`. A call with `{"language":"cpp"}` reads `general.md` and `cpp.md`. Both Plan and Act support it, including delegated reviews. The tool reads the directory on each call, labels global and workspace guides separately and reports gaps. Raise any conflict with the standards owner.

- **Distribution** — Replace the [starter guides](skills/code-conformity/styles/) or add files in `extensions/skills/code-conformity/styles/` before building. Use one Markdown file per language and stable rule IDs. The included rules are editable examples.
- **Installed profile** — Edit `cline/skills/code-conformity/styles/` under the [local profile](../README.md#local-data). Back up changes before upgrading.
- **Project** — Add `.cline/skills/code-conformity/styles/<language>.md` inside the workspace. Changes take effect at the next lookup without a restart.

Use lowercase letters, digits, hyphens and underscores, starting with a letter or digit. Use `cpp.md` for C++ and `general.md` for language-independent rules. Each file can contain up to 256 KiB. Linked files and directories are excluded. Guides may be sent to the configured model. Include only approved material.

## SSH

The plugin uses the system [OpenSSH client](https://man.openbsd.org/ssh.1) at `/usr/bin/ssh` on Ubuntu or in the Windows system OpenSSH directory. Install the [Windows OpenSSH Client feature](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_install_firstuse) if needed. The desktop app can run without SSH. **Test connection** lists tools locally. To check a login, first verify the host key independently and establish trust using the same client and SSH config in a terminal.

Open **Customize → MCP servers → ssh** and add only the environment variables you need. Use **Add variable** once per row. Save the server before the next turn.

| Variable            | Use                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SSH_HOST`          | Fix this registration to one destination such as `staging` or `ops@staging.example.com`. This removes host and port from the model's tool schema. |
| `SSH_USER`          | Supply the account if the host does not include one.                                                                                              |
| `SSH_PORT`          | Set a port from 1 to 65535. Password login defaults to 22. Key login otherwise follows SSH configuration.                                         |
| `SSH_IDENTITY_FILE` | Pass the path to the private key with `-i` and use configured identities. Load encrypted keys into the agent first.                               |
| `SSH_CONFIG`        | Select a trusted SSH config file with `-F`. Local SSH configuration can run programs.                                                             |
| `SSH_PASSWORD`      | Use a single-line account password for a fixed host and explicit user. Use a separate registration per destination.                               |

**Keys or agent.** No variables are required when your existing config works noninteractively. Send `{"host":"staging"}` to `ssh_exec` to check the hostname and user, then `{"host":"staging","command":"uptime"}`. ClineGUI can expand task variables such as `{{HOST}}` in string arguments before approval.

**Password.** Set `SSH_HOST=staging.example.com` and `SSH_USER=ops`, then enter the password only as the value of `SSH_PASSWORD`. The plugin answers one OpenSSH password prompt through its own askpass helper. The password stays out of command arguments and tool schemas. The SSH process and helper receive it through their environment. This mode disables proxies and connection sharing. It requires server support for password authentication. Interactive challenges, MFA and private-key passphrases are unsupported. Re-enter the password after changing the account, host, port or config path.

**Fixed destination.** Omit host and port from all examples below. Use `{}` to verify identity and `{"command":"uptime"}` for a command. By default each call starts a separate client. Set a `shell` name to retain a POSIX shell's directory and exports across calls for five idle minutes. The first call reports **[New shell]**. Wait for one command to finish before sending another to that shell. A disconnect, timeout or shell exit loses its state.

### SSH tools

| Tool            | Example arguments                                                             | Result                                                                      |
| --------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `ssh_exec`      | `{"host":"staging","command":"pwd","shell":"build"}`                          | Exit status and command output                                              |
| `ssh_files`     | `{"host":"staging","action":"read","path":"/srv/app/config.toml","offset":0}` | SFTP text and next byte offset. A complete read returns a SHA-256 revision. |
| `ssh_job_start` | `{"host":"staging","command":"make -C /srv/build test"}`                      | A job ID without waiting for completion                                     |
| `ssh_job`       | `{"id":"JOB_ID","action":"read","offset":0}`                                  | Status and the next output page. Use `cancel` to disconnect the job.        |

For `ssh_files`, use absolute paths. Choose `list` for directories, `read` for UTF-8 ranges up to 256 KiB and `write` for complete UTF-8 files up to 256 KiB. Provide `content` and the last full `revision`, or `new` to create. Replacements check the current digest and require SFTP POSIX rename. Changes racing the final rename are still possible. File ownership, hard links and ACLs may change. Binary `upload` and `download` take a remote `path` and absolute `localPath` and require a new destination. Transfers use the permissions of both accounts. Check both paths before approval.

Background jobs retain the first 8 MiB of combined output in memory for 15 minutes after completion. Read incrementally using the returned offset. They run in separate SSH connections from active foreground commands. Cancellation closes the connection and cannot guarantee remote process termination. Always verify remote state. Plugin shutdown loses job handles.

### Connection settings

Use the same SSH configuration on Linux and Windows. Save it as `~/.ssh/config` on Linux or `%USERPROFILE%\.ssh\config` on Windows. Use forward slashes and `~/` in the file to keep paths portable. A minimal alias looks like this.

```text
Host staging
    HostName staging.example.com
    User ops
    Port 2222
    IdentityFile ~/.ssh/staging
    IdentitiesOnly yes
```

Add the independently verified public host key to `known_hosts` for `[staging.example.com]:2222`. Unknown and changed keys are rejected. If you set `HostKeyAlias`, use that literal name in the file. An explicit `user@host` or `port` in the tool call overrides the corresponding setting in `config`.

For a private server, add a jump host to the same file. The model still calls `ssh_exec` with just `{"host":"internal"}` or adds a command as usual.

```text
Host bastion
    HostName bastion.example.com
    User ops
    IdentityFile ~/.ssh/bastion

Host internal
    HostName internal.example.com
    User ops
    ProxyJump bastion
    IdentityFile ~/.ssh/internal
```

Each hop needs a trusted host key and working local credentials. OpenSSH handles jump hosts in key mode. Use only a trusted local config and verify each hop works noninteractively. The wrapper disables agent forwarding and requests strict host key checks on the target.

Keep private keys readable only by your account. On Linux, if the desktop process cannot reach the SSH agent, set `IdentityAgent` to its absolute socket path in SSH config or set `SSH_AUTH_SOCK` in the MCP environment. On Windows, use the Windows OpenSSH authentication agent.

## Instructions

Rules are plain Markdown. Include a short description in the front matter of a skill or workflow so the model and the slash menu can identify it. See [code-conformity](skills/code-conformity/SKILL.md) for a complete example. A directory can stay empty.

## Profile defaults

The app installs defaults on the first launch of each version. Rebuilding the same version preserves user edits and deletions. Changing versions resets the application profile and installs the new defaults.
