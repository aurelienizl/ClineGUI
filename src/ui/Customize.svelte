<script lang="ts">
  import { onMount } from 'svelte'
  import { Cable, BookOpen, Workflow, GraduationCap, X } from '@lucide/svelte'
  import type { Preferences } from '../shared/api'
  import Instructions from './Instructions.svelte'
  import Servers from './Servers.svelte'
  import './styles/customize.css'
  const pages = [
    { id: 'mcp', label: 'MCP servers', icon: Cable },
    { id: 'rule', label: 'Rules', icon: BookOpen },
    { id: 'skill', label: 'Skills', icon: GraduationCap },
    { id: 'workflow', label: 'Workflows', icon: Workflow },
  ] as const
  let {
    prefs,
    saved,
    close,
    insert,
  }: {
    prefs: Preferences
    saved: (prefs: Preferences) => void
    close: () => void
    insert: (command: string) => void
  } = $props()
  let page = $state<(typeof pages)[number]['id']>('mcp')
  let dirty = $state(false),
    pending = $state(false)
  let dialog: HTMLDialogElement
  onMount(() => dialog.showModal())
  function leave() {
    return !pending && (!dirty || confirm('Discard unsaved changes?'))
  }
  function dismiss() {
    if (leave()) close()
  }
</script>

<dialog
  class="customize"
  aria-label="Customize Cline"
  bind:this={dialog}
  oncancel={(e) => {
    e.preventDefault()
    dismiss()
  }}
>
  <header>
    <h2>Customize Cline</h2>
    <button class="icon" aria-label="Close customization" disabled={pending} onclick={dismiss}>
      <X />
    </button>
  </header>
  <nav>
    {#each pages as tab}
      <button
        class:chosen={page === tab.id}
        disabled={pending}
        onclick={() => {
          if (page !== tab.id && leave()) {
            dirty = false
            page = tab.id
          }
        }}
      >
        <tab.icon />{tab.label}
      </button>
    {/each}
  </nav>
  {#key page}
    {#if page === 'mcp'}<Servers {prefs} {saved} bind:pending bind:dirty />
    {:else}<Instructions kind={page} folder={prefs.folder} {insert} bind:pending bind:dirty />{/if}
  {/key}
</dialog>
