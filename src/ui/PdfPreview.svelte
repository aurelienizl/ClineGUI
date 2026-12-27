<script lang="ts">
  import { onMount } from 'svelte'
  import Popup from './Popup.svelte'
  import { api, nameOf, reason } from './utils'

  let { path, close }: { path: string; close: () => void } = $props()
  let url = $state('')
  let error = $state('')

  onMount(() => {
    let closed = false
    api('pdf', path).then(
      (bytes) => {
        if (!closed) url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      },
      (e) => (error = reason(e)),
    )
    return () => {
      closed = true
      if (url) URL.revokeObjectURL(url)
    }
  })
</script>

<Popup title="PDF preview" variant="editor" closeLabel="Close preview" {close}>
  {#snippet actions()}
    <span class="truncate" title={path}>{nameOf(path)}</span>
    <div class="grow"></div>
  {/snippet}
  {#if error}
    <div class="error" role="alert">{error}</div>
  {:else if url}
    <iframe src={url} title={nameOf(path)}></iframe>
  {:else}
    <p class="hint">Loading PDF…</p>
  {/if}
</Popup>

<style>
  iframe {
    flex: 1;
    border: 0;
  }
</style>
