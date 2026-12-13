<script lang="ts">
  import { onMount } from 'svelte'
  import { X } from '@lucide/svelte'
  import type { Task, Diff } from '../shared/api'
  import { api, getErrorReporter } from './utils'
  const reportError = getErrorReporter()
  let { task, close }: { task: Task; close: (restored: boolean) => void } = $props()
  let run = $state(0),
    files = $state<string[]>([]),
    revision = $state(''),
    index = $state(0),
    busy = $state(false),
    error = $state(''),
    confirming = $state(false)
  let dialog: HTMLDialogElement
  onMount(() => {
    dialog.showModal()
    run = task.checkpoints.at(-1)!
    void compare()
  })
  const target = () => ({ sessionId: task.id, checkpointRunCount: run })
  async function compare() {
    busy = true
    index = 0
    error = ''
    confirming = false
    files = []
    try {
      const result = await api('compare', target())
      files = result.files
      revision = result.revision
    } catch (e) {
      error = reportError(e, 'Checkpoint')
    } finally {
      busy = false
    }
  }
  let preview = $state<Diff>(),
    notice = $state('')
  const DiffView = import('./CheckpointDiff.svelte')
  $effect(() => {
    const request = { revision, index }
    notice = ''
    preview = undefined
    if (!files[index]) return
    let stale = false
    api('preview', request)
      .then((value) => {
        if (!stale) preview = value
      })
      .catch((e) => {
        if (!stale) notice = reportError(e, 'Checkpoint')
      })
    return () => {
      stale = true
    }
  })
  async function restore() {
    if (!confirming) {
      confirming = true
      return
    }
    busy = true
    try {
      const latest = await api('restore', { ...target(), revision })
      if (latest) {
        files = latest.files
        revision = latest.revision
        index = 0
        confirming = false
        error = reportError('Files changed during review. Check the latest comparison.', 'Checkpoint')
        return
      }
      close(true)
    } catch (e) {
      error = reportError(e, 'Checkpoint')
    } finally {
      busy = false
    }
  }
</script>

<dialog
  class="checkpoints"
  bind:this={dialog}
  oncancel={(e) => {
    e.preventDefault()
    if (!confirming || !busy) close(false)
  }}
>
  <header>
    <h2>Checkpoints</h2>
    <button class="icon" disabled={busy && confirming} aria-label="Close" onclick={() => close(false)}>
      <X />
    </button>
  </header>
  <section>
    <div class="pair">
      <label>
        Git snapshot<select
          disabled={busy}
          value={run}
          onchange={(e) => {
            run = Number(e.currentTarget.value)
            void compare()
          }}
        >
          {#each task.checkpoints as n}<option value={n}>Before turn {n}</option>{/each}
        </select>
      </label>
      <label>
        Changed files ({files.length})<select disabled={busy} bind:value={index}>
          {#each files as file, i}<option value={i}>{file}</option>{/each}
        </select>
      </label>
    </div>
    {#if error}<p class="error">{error}</p>{/if}
    {#if files[index]}
      <div class="pair">
        <p>Checkpoint</p>
        <p>Current workspace</p>
      </div>
      {#if preview}
        {#await DiffView then component}
          {#key preview}<component.default diff={preview} />{/key}
        {/await}
      {:else}<p>{notice || 'Loading preview…'}</p>{/if}
    {:else if !error}<p>{busy ? 'Checking workspace…' : 'No changes detected.'}</p>{/if}
    {#if confirming}<p class="error">
        This restores the entire Git workspace, including changes you made outside Cline. Unsaved work
        may be lost. Chat history stays intact.
      </p>{/if}
  </section>
  <footer>
    <button disabled={busy && confirming} onclick={() => close(false)}>Cancel</button><button
      class="primary"
      disabled={busy || !files.length}
      onclick={restore}
    >
      {confirming ? 'Confirm restore' : 'Restore workspace'}
    </button>
  </footer>
</dialog>
