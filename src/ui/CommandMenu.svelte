<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { Workflow, GraduationCap, CornerDownLeft } from '@lucide/svelte'
  import { api, reason } from './utils'
  import type { Instruction } from '../shared/customization'
  import { suggestions } from '../shared/commands'

  let {
    query,
    choose,
    dismiss,
    customize,
  }: { query: string; choose: (item: Instruction) => void; dismiss: () => void; customize: () => void } =
    $props()
  let items = $state<Instruction[]>([]),
    loading = $state(true),
    error = $state('')
  let selected = $state(0),
    list: HTMLDivElement
  const matches = $derived(suggestions(items, query))
  onMount(() => {
    api('instructions', { action: 'list' })
      .then((data) => (items = data.items))
      .catch((e) => (error = reason(e)))
      .finally(() => (loading = false))
  })
  $effect(() => {
    if (query) selected = 0
  })
  export function handle(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      dismiss()
      return true
    }
    if (e.shiftKey) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!matches.length) return false
      selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
      tick().then(() => list?.children[selected]?.scrollIntoView({ block: 'nearest' }))
      return true
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      const item = matches[selected]
      if (item) choose(item)
      return !!item || loading
    }
    return false
  }
</script>

<div class="commands" onpointerdown={(e) => e.preventDefault()} role="group" aria-label="Slash commands">
  <div class="row heading">
    Skills &amp; workflows
    <div class="grow"></div>
    <button onclick={customize}>Manage</button>
  </div>
  <div class="matches" bind:this={list} role="listbox" aria-label="Available commands">
    {#each matches as item, index (item.path)}
      <button
        role="option"
        aria-selected={index === selected}
        class:chosen={index === selected}
        tabindex="-1"
        onclick={() => choose(item)}
      >
        {#if item.kind === 'skill'}<GraduationCap />{:else}<Workflow />{/if}
        <span class="truncate">
          <b>/{item.kind} {item.command}</b>{#if item.description}<small class="truncate">
              {item.description}
            </small>{/if}
        </span>
        <span class="grow"></span>{item.scope === 'global' ? 'Global' : 'Workspace'}
        {#if index === selected}<CornerDownLeft />{/if}
      </button>
    {/each}
  </div>
  {#if !matches.length}<p class="hint" role="status">
      {error ||
        (loading ? 'Loading commands…' : 'No matching commands. Create or enable one in Customize.')}
    </p>{/if}
</div>

<style>
  .commands {
    position: absolute;
    bottom: calc(100% + 10px);
    left: 0;
    z-index: 5;
    width: min(470px, 100%);
    background: var(--surface);
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    box-shadow: 0 12px 40px #0003;
    padding: 6px;
  }
  .heading {
    margin: 0 5px 5px 10px;
    color: var(--sub);
    font-weight: 550;
  }
  .heading button {
    color: var(--accent);
  }
  .matches {
    overflow: auto;
    max-height: min(225px, 25vh);
    overscroll-behavior: contain;
  }
  .matches button {
    display: flex;
    width: 100%;
    text-align: left;
    font-size: 11px;
    gap: 12px;
    padding: 10px;
  }
  .matches b {
    font-size: 13px;
    font-weight: 550;
    color: var(--ink);
  }
  .matches small {
    display: block;
    margin: 2px 0 0;
  }
  .matches :global(svg) {
    color: var(--accent);
  }
</style>
