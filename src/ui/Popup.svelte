<script lang="ts">
  import type { Snippet } from 'svelte'
  import { X } from '@lucide/svelte'

  let {
    title,
    close,
    closeLabel,
    pending = false,
    visible = true,
    actions,
    variant = 'settings',
    children,
  }: {
    title: string
    close: () => void
    closeLabel: string
    pending?: boolean
    visible?: boolean
    actions?: Snippet
    variant?: 'settings' | 'customize' | 'memory' | 'output' | 'editor' | 'terminal'
    children: Snippet
  } = $props()
  let dialog: HTMLDialogElement
  // The editor and terminal can hide without destroying their live sessions.
  $effect(() => {
    if (!visible) return
    const element = dialog
    element.showModal()
    return () => element.close()
  })
</script>

<dialog
  bind:this={dialog}
  class={variant}
  aria-label={title}
  oncancel={(event) => {
    event.preventDefault()
    if (!pending) close()
  }}
>
  <header>
    <h2>{title}</h2>
    {@render actions?.()}
    <button class="icon" aria-label={closeLabel} title={closeLabel} disabled={pending} onclick={close}>
      <X />
    </button>
  </header>
  {@render children()}
</dialog>
