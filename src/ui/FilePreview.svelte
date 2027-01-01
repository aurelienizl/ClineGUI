<script lang="ts">
  import { onMount } from 'svelte'
  import { previewType } from '../shared/citation'
  import Popup from './Popup.svelte'
  import { api, nameOf, reason } from './utils'

  let { path, close }: { path: string; close: () => void } = $props()
  const type = $derived(previewType(path))
  const pdf = $derived(type === 'application/pdf')
  let original = $state(false)
  let url = $state('')
  let error = $state('')

  onMount(() => {
    let closed = false
    api('preview', path).then(
      (bytes) => {
        if (!closed) url = URL.createObjectURL(new Blob([bytes], { type }))
      },
      (e) => (error = reason(e)),
    )
    return () => {
      closed = true
      if (url) URL.revokeObjectURL(url)
    }
  })
</script>

<Popup title={pdf ? 'PDF preview' : 'Image preview'} variant="editor" closeLabel="Close preview" {close}>
  {#snippet actions()}
    <span class="truncate" title={path}>{nameOf(path)}</span>
    <div class="grow"></div>
  {/snippet}
  {#if error}
    <div class="error" role="alert">{error}</div>
  {:else if url && pdf}
    <iframe src={url} title={nameOf(path)}></iframe>
  {:else if url}
    <button
      class:original
      aria-label={original ? 'Fit image' : 'Original size'}
      onclick={() => (original = !original)}
    >
      <img src={url} alt={nameOf(path)} onerror={() => (error = 'Cannot decode this image.')} />
    </button>
  {:else}
    <p class="hint">Loading…</p>
  {/if}
</Popup>

<style>
  button {
    flex: 1;
    overflow: auto;
    justify-content: start;
    align-items: start;
    cursor: zoom-in;
  }
  img {
    flex: none;
    margin: auto;
  }
  button:not(.original) img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  button.original {
    cursor: zoom-out;
  }
  iframe {
    flex: 1;
    border: 0;
  }
</style>
