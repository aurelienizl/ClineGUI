<script lang="ts">
  import { CircleAlert, CircleCheck, X } from '@lucide/svelte'
  import { onDestroy } from 'svelte'

  type Notice = { id: number; title: string; detail: string; failed: boolean }
  let items = $state<Notice[]>([])
  let next = 0
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  function dismiss(id: number) {
    clearTimeout(timers.get(id))
    timers.delete(id)
    items = items.filter((item) => item.id !== id)
  }
  export function show(title: string, detail = '', failed = false) {
    const duplicate = items.find((item) => item.title === title && item.detail === detail)
    if (duplicate) dismiss(duplicate.id)
    if (items.length === 3) dismiss(items[0]!.id)
    const id = ++next
    items.push({ id, title, detail, failed })
    timers.set(
      id,
      setTimeout(() => dismiss(id), failed ? 9000 : 3500),
    )
  }
  onDestroy(() => timers.forEach((timer) => clearTimeout(timer)))
</script>

<div class="notifications" aria-live="polite">
  {#each items as item (item.id)}
    <div class="toast" class:failed={item.failed} role={item.failed ? 'alert' : 'status'}>
      {#if item.failed}<CircleAlert />{:else}<CircleCheck />{/if}
      <div class="grow">
        <b>{item.title}</b>{#if item.detail}<p>{item.detail}</p>{/if}
      </div>
      <button class="icon" aria-label="Dismiss notification" onclick={() => dismiss(item.id)}>
        <X />
      </button>
    </div>
  {/each}
</div>

<style>
  .notifications {
    position: fixed;
    top: 62px;
    right: 14px;
    z-index: 20;
    display: grid;
    gap: 8px;
    max-width: min(360px, 90vw);
    pointer-events: none;
  }
  .toast {
    pointer-events: auto;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    background: var(--surface);
    border: 1px solid var(--edge);
    border-radius: 8px;
    box-shadow: 0 6px 26px #0002;
    font-size: 13px;
  }
  .toast > :global(svg) {
    color: var(--accent);
    margin-top: 2px;
    flex-shrink: 0;
  }
  .toast.failed > :global(svg) {
    color: var(--error);
  }
  button {
    margin: -5px;
  }
  p {
    color: var(--sub);
    margin: 4px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 24vh;
    overflow: auto;
  }
</style>
