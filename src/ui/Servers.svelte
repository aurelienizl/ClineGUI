<script lang="ts">
  import { visibleServers, builtins, isBuiltin } from '../shared/servers'

  import { Plus, Trash2, ArrowLeft, Cable, SquareTerminal, Globe, Check, X } from '@lucide/svelte'
  import type { Preferences } from '../shared/api'
  import type { Server, McpTool } from '../shared/customization'
  import { api, getErrorReporter, nameOf } from './utils'
  let {
    prefs,
    saved,
    pending = $bindable(),
    dirty = $bindable(),
  }: { prefs: Preferences; saved: (p: Preferences) => void; pending: boolean; dirty: boolean } = $props()
  let servers = $derived(visibleServers(prefs.servers, prefs.folder))
  const report = getErrorReporter()
  let draft = $state<Server>()
  let tools = $state<McpTool[]>()
  let error = $state('')
  let testing = $state(false)
  function reveal(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' })
  }
  function edit(server?: Server) {
    dirty = false
    tools = undefined
    error = ''
    draft = server
      ? $state.snapshot(server)
      : {
          id: crypto.randomUUID(),
          type: 'stdio',
          workspace: prefs.folder || undefined,
          name: '',
          enabled: true,
          target: '',
          args: [],
          cwd: '',
          values: [],
        }
  }
  function back() {
    if (dirty && !confirm('Discard unsaved changes?')) return
    dirty = false
    draft = undefined
    tools = undefined
    error = ''
  }
  function changed() {
    dirty = true
    tools = undefined
    error = ''
  }
  async function change(input: Server | { remove: string }) {
    if (pending) return
    pending = true
    try {
      saved(await api('servers', $state.snapshot(input)))
      dirty = false
      back()
    } catch (e) {
      error = report(e, 'MCP server')
    } finally {
      pending = false
    }
  }
  async function inspect() {
    if (!draft || pending) return
    testing = pending = true
    tools = undefined
    error = ''
    try {
      tools = await api('inspect', $state.snapshot(draft))
    } catch (e) {
      error = report(e, 'MCP connection')
    } finally {
      testing = pending = false
    }
  }
</script>

{#if draft}
  {@const builtin = draft.type === 'builtin'}
  {@const local = draft.type === 'stdio'}
  <section>
    <div class="row">
      <button class="icon" disabled={pending} aria-label="Back to servers" onclick={back}>
        <ArrowLeft />
      </button>
      <b>{servers.some((s) => s.id === draft?.id) ? 'Edit server' : 'Add server'}</b>
      <div class="grow"></div>
      <label class="checkbox">
        <input
          type="checkbox"
          disabled={pending}
          bind:checked={draft.enabled}
          onchange={changed}
        />Enabled
      </label>
    </div>
    <fieldset disabled={pending} oninput={changed}>
      <div class="pair">
        <label>Server name<input placeholder="project-docs" bind:value={draft.name} /></label>
        <label>
          Transport<select
            bind:value={draft.type}
            onchange={(event) => {
              if (draft) {
                draft.target = event.currentTarget.value === 'builtin' ? 'project-map' : ''
                draft.values = []
                draft.args = []
                draft.cwd = ''
              }
              changed()
            }}
          >
            <option value="builtin">Built into ClineGUI</option>
            <option value="stdio">Local command (stdio)</option>
            <option value="streamableHttp">Streamable HTTP</option>
            <option value="sse">Server-sent events (SSE)</option>
          </select>
        </label>
      </div>
      <label>
        Scope<select bind:value={draft.workspace} onchange={changed}>
          <option value={undefined}>Global · All workspaces</option>
          <option value={prefs.folder} disabled={!prefs.folder}>
            Workspace · {nameOf(prefs.folder) || 'Open a folder first'}
          </option>
        </select>
      </label>
      {#if builtin}
        <label>
          Built-in server<select bind:value={draft.target} onchange={changed}>
            {#each Object.keys(builtins) as name}
              <option value={name}>{name}</option>
            {/each}
          </select>
        </label>
        {#if isBuiltin(draft.target)}
          <small>{builtins[draft.target]} Runs locally when called. No credentials required.</small>
        {/if}
      {:else}
        {#if local}
          <label>
            Executable<input placeholder="python3 or an absolute path" bind:value={draft.target} />
          </label>
          <label>
            Arguments · one per line<textarea
              rows="2"
              placeholder="/path/to/server.py"
              value={draft.args.join('\n')}
              oninput={(e) => {
                if (draft) draft.args = e.currentTarget.value ? e.currentTarget.value.split('\n') : []
              }}></textarea>
          </label>
          <label>
            Working directory<input placeholder="Optional absolute path" bind:value={draft.cwd} />
          </label>
        {:else}
          <label>
            Server URL<input
              type="url"
              placeholder="https://example.org/mcp"
              bind:value={draft.target}
            />
          </label>
        {/if}
        <div class="row heading">
          {local ? 'Environment variables' : 'Request headers'}
          <div class="grow"></div>
          <button
            class="outline"
            onclick={() => {
              draft?.values.push({ name: '', saved: false })
              changed()
            }}
          >
            <Plus />{local ? 'Add variable' : 'Add header'}
          </button>
        </div>
        {#each draft.values as row, i (row)}
          <div class="row header-input">
            <input
              aria-label="Name"
              placeholder={local ? 'Variable name' : 'Header name'}
              oninput={() => (row.saved = false)}
              bind:value={row.name}
            />
            <input
              aria-label="Value"
              type="password"
              autocomplete="off"
              placeholder={row.saved ? 'Saved ••••••••' : 'Value'}
              bind:value={row.value}
            />
            <button
              class="icon"
              aria-label="Remove value"
              onclick={() => {
                draft?.values.splice(i, 1)
                changed()
              }}
            >
              <X />
            </button>
          </div>
        {/each}
        <small>
          {prefs.secure
            ? 'Header and environment values are encrypted on this device.'
            : 'Header and environment values last until you quit.'} Keep secrets out of URLs and arguments.
        </small>
      {/if}
      <label>
        Timeout (seconds)<input
          type="number"
          min="1"
          placeholder="SDK default"
          bind:value={draft.timeout}
        />
      </label>
    </fieldset>
    {#if local}<small>
        Testing starts this command as your user. Install its runtime and dependencies separately.
      </small>{/if}
    {#if tools}
      <div use:reveal class="tools" aria-live="polite">
        <div class="row">
          <Check />Connected · {tools.length}
          {tools.length === 1 ? 'tool' : 'tools'}
        </div>
        {#each tools as tool}
          <details>
            <summary>{tool.name}{tool.readOnly ? ' · read-only' : ''}</summary>{tool.description ||
              'No description'}
          </details>
        {/each}
      </div>
    {/if}
    {#if error}<p use:reveal class="error">{error}</p>{/if}
  </section>
  <footer>
    <button class="outline" disabled={pending} onclick={inspect}>
      <Cable />{testing ? 'Testing…' : 'Test connection'}
    </button>
    <div class="grow"></div>
    <button disabled={pending} onclick={back}>Cancel</button>
    <button class="primary" disabled={pending} onclick={() => draft && change(draft)}>
      Save server
    </button>
  </footer>
{:else}
  <section>
    <div class="row">
      <p>A workspace server overrides a global server with the same name.</p>
      <div class="grow"></div>
      <button disabled={pending} class="primary" onclick={() => edit()}><Plus />Add server</button>
    </div>
    {#each servers as server (server.id)}
      <div class="row entry">
        <button class="item" disabled={pending} onclick={() => edit(server)}>
          {#if server.type === 'builtin'}<Cable />{:else if server.type === 'stdio'}<SquareTerminal
            />{:else}<Globe />{/if}
          <span class="truncate">
            <b>{server.name}</b><small class="truncate">
              {server.workspace ? 'Workspace' : 'Global'} · {#if !server.workspace && servers.some((s) => s.workspace && s.name.toLowerCase() === server.name.toLowerCase())}Overridden
                ·
              {/if}
              {server.type === 'builtin'
                ? 'Built-in · ' + (isBuiltin(server.target) ? builtins[server.target] : server.target)
                : server.type === 'stdio'
                  ? 'Local command'
                  : server.type === 'sse'
                    ? 'SSE'
                    : 'Streamable HTTP'}{server.values.some((v) => !v.saved) ? ' · Re-enter values' : ''}
            </small>
          </span>
        </button>
        <button disabled={pending} onclick={() => edit(server)}>Edit</button>
        <button
          class:chosen={server.enabled}
          aria-label={(server.enabled ? 'Disable ' : 'Enable ') + server.name}
          disabled={pending}
          onclick={() => change({ ...server, enabled: !server.enabled })}
        >
          {server.enabled ? 'Enabled' : 'Disabled'}
        </button>
        <button
          class="icon"
          aria-label={'Remove ' + server.name}
          disabled={pending}
          onclick={() => {
            if (confirm('Remove ' + server.name + ' from ClineGUI?')) void change({ remove: server.id })
          }}
        >
          <Trash2 />
        </button>
      </div>
    {:else}
      <div class="blank">
        <Cable /><strong>No MCP servers yet</strong>Connect a local process or a remote HTTP or SSE
        endpoint.
      </div>
    {/each}
    {#if error}<p use:reveal class="error">{error}</p>{/if}
  </section>
{/if}
