<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { Plus, Search, Trash2 } from '@lucide/svelte'
  import type { Notes } from '../shared/task'

  let { draft = $bindable() }: { draft: Notes } = $props()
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
  async function add() {
    query = ''
    draft.variables.unshift({ name: '', value: '' })
    await tick()
    const field = table.querySelector<HTMLInputElement>('input')
    field?.focus()
    field?.scrollIntoView({ block: 'center' })
  }
</script>

<div class="row toolbar">
  <div class="lookup grow">
    <Search /><input
      type="search"
      aria-label="Search values"
      placeholder="Find a name or value"
      bind:value={query}
    />
  </div>
  <button type="button" onclick={add}><Plus />Add variable</button>
</div>

<div bind:this={table}>
  {#if variables.length}
    <div class="grid labels">
      <span>Name</span><span>Value</span>
    </div>
  {/if}
  {#each variables as row (row)}
    <div class="grid">
      <input
        aria-label="Variable name"
        maxlength="64"
        placeholder="HOST"
        spellcheck="false"
        bind:value={row.name}
      />
      <input
        aria-label="Variable value"
        placeholder="build-01.internal"
        spellcheck="false"
        bind:value={row.value}
      />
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
  {#if !variables.length}<div class="empty">
      {filter ? 'No matching names or values.' : 'Add a reusable value such as HOST, USER or VERSION.'}
    </div>{/if}
</div>
<small>
  Variables are plain text, shared with the model and editable by it in Act. Never store credentials.
</small>
<p>
  Reuse <code>{'{{HOST}}'}</code> in commands, jobs and MCP string arguments. Check the expanded value before
  approving.
</p>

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
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) 32px;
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
    font-family: var(--mono);
  }
  .empty {
    color: var(--sub);
    padding: 38px 12px;
    text-align: center;
    border: 1px dashed var(--edge);
    border-radius: var(--radius);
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
</style>
