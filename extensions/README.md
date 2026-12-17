# Bundled extensions

Build either x64 bundle from the repository root with GNU Make, Go 1.26+ and Node 24. No npm dependencies are needed. On Linux, if Go or Node is missing, Make uses the repository's Docker development image.

```sh
cd extensions
make linux
make windows
```

Each target replaces only its own output. Copy the entire output directory to keep the relative paths in `config.json` valid.

| Output          | SSH executable    | Registration and instructions  |
| --------------- | ----------------- | ------------------------------ |
| `dist/linux/`   | `bin/ssh-mcp`     | `config.json`, `instructions/` |
| `dist/windows/` | `bin/ssh-mcp.exe` | `config.json`, `instructions/` |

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

## SSH

The standalone binary includes the SSH protocol implementation. It works with an empty PATH. Send `{"host":"staging"}` to `ssh_exec` to check the hostname and account, then `{"host":"staging","command":"uptime"}` to run a command. An explicit destination such as `{"host":"ops@server","port":2222,"command":"uptime"}` also works. By default each call opens a new noninteractive shell. Connections reuse verified routes for five idle minutes. Set a `shell` name to retain a POSIX shell's directory and exports across calls to the same host and port. The first call reports **[New shell]**. Calls in one named shell are sequential. A disconnect, timeout or shell exit loses its state. Interactive programs are unsupported.

In ClineGUI, **Task memory → Variables & secrets → Add secret** can bind a password to the final destination. The desktop tool accepts a named reference such as `"password":"{{SSH_PASSWORD}}"` with the exact `user@host` and explicit port. The standalone server does not expand placeholders. The bundled executable must run with its default command and no custom arguments or environment entries. The app supplies the password locally after approval. Jump hosts still use local identities and each hop requires a verified host key. Never put passwords in model arguments or command strings.

### SSH v2 tools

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

Add the independently verified public host key to `known_hosts` for `[staging.example.com]:2222`. Unknown and changed keys are rejected. The client accepts a single `UserKnownHostsFile` path. If you set `HostKeyAlias`, use that literal name in the file. An explicit `user@host` or `port` in the tool call overrides the corresponding setting in `config`.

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

Each hop needs its own trusted host key and uses local credentials. The client supports up to eight jump hosts, including comma-separated `[user@]host[:port]` entries. The command runs only on the destination. `ProxyCommand` is rejected because it would execute a local program.

Identity paths support `%d` (home), `%n` (original host), `%h` (resolved host), `%r` (remote account), `%p` (port) and `%%` (literal percent). Without an explicit identity, the client tries `id_rsa`, `id_ecdsa` and `id_ed25519`. Keep private files readable only by your account. For encrypted keys, load the key into an agent. The client can use the Windows OpenSSH agent pipe or a Linux agent socket. On Linux, set `IdentityAgent` to an absolute socket path in `config` or set `SSH_AUTH_SOCK` in the MCP environment. Use `IdentityAgent none` to disable agent access. Password prompts and agent forwarding are unsupported.

## Instructions

Rules are plain Markdown. Include a short description in the front matter of a skill or workflow so the model and the slash menu can identify it. See [systemd-service](skills/systemd-service/SKILL.md) for a complete example. A directory can stay empty.

## Profile defaults

Profiles import newly added server names and instruction paths once. Rebuilding with the same names keeps users' edits, overrides and deletions. A new build replaces packaged binaries in place. Removing a server from the distribution leaves any existing profile registration intact.
