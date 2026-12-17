<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { KeyRound, Plus, Search, Trash2 } from '@lucide/svelte'
  import type { Notes } from '../shared/task'

  let { draft = $bindable(), secure }: { draft: Notes; secure: boolean } = $props()
  let query = $state('')
  let table: HTMLDivElement
  const filter = $derived(query.trim().toLowerCase())
  // An edit to the matched text must not remove the field while typing.
  const matches = (query: string, text: string) => text.toLowerCase().includes(query)
  const variables = $derived(
    draft.variables.filter((row) =>
      matches(
        filter,
        untrack(() => row.name + ' ' + row.value),
      ),
    ),
  )
  const secrets = $derived(
    draft.secrets.filter((row) =>
      matches(
        filter,
        untrack(() => row.name + ' ' + (row.ssh?.host ?? '')),
      ),
    ),
  )
  async function add(secret: boolean) {
    query = ''
    if (secret) draft.secrets.unshift({ name: '', value: '', ssh: { host: '', port: 22 } })
    else draft.variables.unshift({ name: '', value: '' })
    await tick()
    const field = table.querySelector<HTMLInputElement>(secret ? '.secret input' : '.variable input')
    field?.focus()
    field?.scrollIntoView({ block: 'center' })
  }
</script>

<div class="row toolbar">
  <div class="lookup grow">
    <Search /><input
      type="search"
      aria-label="Search values"
      placeholder="Find a name, value or SSH host"
      bind:value={query}
    />
  </div>
  <button type="button" onclick={() => add(false)}><Plus />Add variable</button>
  <button type="button" onclick={() => add(true)}><KeyRound />Add secret</button>
</div>

<div bind:this={table}>
  {#if variables.length || secrets.length}
    <div class="grid labels">
      <span>Name</span><span>Type</span><span>Value</span><span>Editable by</span>
    </div>
  {/if}
  {#each variables as row (row)}
    <div class="grid variable">
      <input
        aria-label="Variable name"
        maxlength="64"
        placeholder="HOST"
        spellcheck="false"
        bind:value={row.name}
      />
      <span class="tag">Variable</span>
      <input
        aria-label="Variable value"
        placeholder="build-01.internal"
        spellcheck="false"
        bind:value={row.value}
      />
      <span>You + model</span>
      <button
        type="button"
        class="icon"
        aria-label={'Remove variable ' + row.name}
        onclick={() => draft.variables.splice(draft.variables.indexOf(row), 1)}
      >
        <Trash2 />
      </button>
    </div>
  {/each}
  {#each secrets as row (row)}
    <div class="grid secret">
      <input
        aria-label="Secret name"
        maxlength="64"
        placeholder="SSH_PASSWORD"
        readonly={row.saved !== undefined}
        spellcheck="false"
        bind:value={row.name}
      />
      <span class="tag">Secret</span>
      <input
        type="password"
        aria-label="Secret value"
        autocomplete="new-password"
        placeholder={row.saved
          ? 'Saved · type to replace'
          : row.saved === false
            ? 'Unavailable · re-enter'
            : 'Enter secret'}
        bind:value={row.value}
      />
      <span>You</span>
      <button
        type="button"
        class="icon"
        aria-label={'Remove secret ' + row.name}
        onclick={() => draft.secrets.splice(draft.secrets.indexOf(row), 1)}
      >
        <Trash2 />
      </button>
      <div class="row target">
        <span>Allowed use</span>
        <select
          aria-label="Allowed use"
          disabled={row.saved !== undefined}
          value={row.ssh ? 'ssh' : 'none'}
          onchange={(e) =>
            (row.ssh = e.currentTarget.value === 'ssh' ? { host: '', port: 22 } : undefined)}
        >
          <option value="ssh">SSH password</option><option value="none">Store only</option>
        </select>
        {#if row.ssh}
          <input
            aria-label="SSH destination"
            placeholder="user@host"
            readonly={row.saved !== undefined}
            bind:value={row.ssh.host}
          />
          <span>Port</span><input
            aria-label="SSH port"
            type="number"
            min="1"
            max="65535"
            readonly={row.saved !== undefined}
            bind:value={row.ssh.port}
          />
        {/if}
      </div>
    </div>
  {/each}
  {#if !variables.length && !secrets.length}<div class="empty">
      {filter ? 'No matching names or values.' : 'Add a reusable value such as HOST, USER or VERSION.'}
    </div>{/if}
</div>
<small>Variable values are shared. The model sees secret names and allowed destinations.</small>
{#if draft.secrets.length}<small class:warning={!secure}>
    <KeyRound />{secure
      ? 'Secrets are encrypted on this device.'
      : 'System keyring unavailable. New secrets last until the app closes.'} Secret changes apply next turn.
  </small>{/if}
<div class="example">
  <strong>Using references</strong>
  <p>
    Use <code>{'{{NAME}}'}</code> in commands, jobs and MCP arguments. The approved command runs with the expanded
    values.
  </p>
  <p>
    For SSH, pass <code>{'{{SSH_PASSWORD}}'}</code> in the password field with the exact login and port. Keep
    secrets out of commands and notes.
  </p>
</div>

<style>
  .toolbar {
    position: sticky;
    top: -16px;
    background: var(--surface);
    padding: 12px 0;
    margin-top: -12px;
    z-index: 1;
  }
  .toolbar button {
    background: var(--tint);
    color: var(--accent);
  }
  .toolbar button:hover {
    background: var(--hover);
  }
  .lookup {
    position: relative;
    min-width: 0;
  }
  .lookup input {
    padding-left: 34px;
  }
  .lookup :global(svg) {
    position: absolute;
    top: 10px;
    left: 10px;
    color: var(--sub);
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) 76px minmax(0, 1.45fr) 86px 32px;
    align-items: center;
    gap: 12px;
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
    font-size: 12px;
    color: var(--sub);
  }
  .labels {
    padding: 6px 0;
  }
  .grid > input {
    font-family: monospace;
  }
  .tag {
    justify-self: start;
    background: color-mix(in srgb, var(--blue) 12%, transparent);
    color: var(--blue);
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 6px;
  }
  .secret .tag {
    background: color-mix(in srgb, var(--violet) 12%, transparent);
    color: var(--violet);
  }
  .target {
    grid-column: 1/-2;
    white-space: nowrap;
    gap: 12px;
  }
  .target select {
    max-width: 155px;
  }
  input[type='number'] {
    max-width: 90px;
  }
  input[readonly] {
    border-color: transparent;
    background: transparent;
    color: var(--sub);
  }
  .empty {
    color: var(--sub);
    padding: 38px 12px;
    text-align: center;
    border: 1px dashed var(--edge);
    border-radius: 8px;
  }
  .example {
    margin-top: 20px;
    border: 1px solid var(--edge);
    background: var(--bg);
    border-radius: 10px;
    padding: 14px;
  }
  p,
  small {
    font-size: 12px;
    color: var(--sub);
    margin: 10px 0 0;
  }
  code {
    color: var(--accent);
  }
  .warning {
    color: var(--amber);
  }
</style>
