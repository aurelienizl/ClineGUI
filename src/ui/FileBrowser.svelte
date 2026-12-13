<script lang="ts">
  import { CornerLeftUp, Folder, File } from '@lucide/svelte'
  import { api, nameOf, getErrorReporter } from './utils'
  import type { Entry } from '../shared/api'

  const reportError = getErrorReporter()
  let {
    workspace,
    path,
    open,
  }: {
    workspace: string
    path: string
    open: (path: string) => void
  } = $props()
  let folder = $state('')
  let entries = $state<Entry[]>([])
  let request = 0

  export async function navigate(directory = '') {
    const id = ++request
    try {
      const result = await api('list', directory)
      if (id !== request) return
      entries = result
      folder = directory
    } catch (error) {
      if (id === request) reportError(error, 'Files')
    }
  }

  export function refresh() {
    return navigate(folder)
  }

  $effect(() => {
    void navigate()
    return () => {
      request++
    }
  })
</script>

<button
  class="nav"
  title="Parent directory"
  disabled={!folder}
  onclick={() => navigate(folder.split(/[\\/]/).slice(0, -1).join('/'))}
>
  <CornerLeftUp /><span class="truncate">{folder || nameOf(workspace)}</span>
</button>
<div class="scroll">
  {#each entries as entry}
    <button
      class="nav"
      class:active={path === entry.path}
      onclick={() => (entry.directory ? navigate(entry.path) : open(entry.path))}
    >
      {#if entry.directory}<Folder />{:else}<File />{/if}<span class="truncate">
        {nameOf(entry.path)}
      </span>
    </button>
  {:else}<p class="hint">Empty folder</p>{/each}
</div>
