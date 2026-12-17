<script lang="ts">
  import { untrack, type Snippet } from 'svelte'

  let {
    name,
    edge,
    min,
    max,
    initial,
    hidden = false,
    children,
  }: {
    name: string
    edge: 'left' | 'right' | 'top'
    min: number
    max: number
    initial: number
    hidden?: boolean
    children: Snippet
  } = $props()

  const key = untrack(() => 'pane.' + name)
  const saved = Number(localStorage.getItem(key))
  let preferred = $state<number | undefined>(Number.isFinite(saved) && saved > 0 ? saved : undefined)
  let drag = $state<{ id: number; offset: number; start: number }>()
  const horizontal = $derived(edge === 'top')
  const direction = $derived(edge === 'right' ? 1 : -1)
  const limit = $derived(Math.max(min, max))
  const clamp = (value: number) => Math.round(Math.max(min, Math.min(limit, value)))
  // Temporary constraints, such as a smaller window, keep the user's preferred size intact.
  const size = $derived(clamp(preferred ?? initial))

  function save(value?: number) {
    preferred = value
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  }

  function coordinate(event: PointerEvent) {
    return horizontal ? event.clientY : event.clientX
  }

  function start(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.button !== 0 || !event.isPrimary || drag) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, offset: coordinate(event), start: size }
  }

  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return
    preferred = clamp(drag.start + direction * (coordinate(event) - drag.offset))
  }

  function finish(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return
    drag = undefined
    save(preferred)
  }

  function keyboard(event: KeyboardEvent) {
    const step = event.shiftKey ? 40 : 10
    if (event.key === (horizontal ? 'ArrowUp' : 'ArrowLeft')) save(clamp(size - direction * step))
    else if (event.key === (horizontal ? 'ArrowDown' : 'ArrowRight'))
      save(clamp(size + direction * step))
    else if (event.key === 'Home') save(min)
    else if (event.key === 'End') save(limit)
    else if (event.key === 'Enter') save()
    else return
    event.preventDefault()
  }
</script>

<div
  id={key}
  class="pane"
  {hidden}
  style:width={horizontal ? undefined : size + 'px'}
  style:height={horizontal ? size + 'px' : undefined}
>
  {@render children()}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable separator is an interactive window splitter.) -->
  <div
    class="handle {edge}"
    class:dragging={!!drag}
    role="separator"
    aria-controls={key}
    tabindex="0"
    aria-label={'Resize ' + name}
    aria-orientation={horizontal ? 'horizontal' : 'vertical'}
    aria-valuemin={min}
    aria-valuemax={limit}
    aria-valuenow={size}
    aria-valuetext={size + ' pixels'}
    title="Drag or use arrow keys to resize. Double-click or press Enter to reset."
    onpointerdown={start}
    onpointermove={move}
    onlostpointercapture={finish}
    ondblclick={() => save()}
    onkeydown={keyboard}
  ></div>
</div>

<style>
  .pane {
    position: relative;
    flex: none;
    min-height: 0;
    min-width: 0;
  }
  .handle {
    position: absolute;
    z-index: 4;
    inset-block: 0;
    width: 9px;
    cursor: col-resize;
    touch-action: none;
    user-select: none;
    outline: none;
  }
  .left {
    left: -4px;
  }
  .right {
    right: -4px;
  }
  .top {
    inset: -4px 0 auto;
    width: auto;
    height: 9px;
    cursor: row-resize;
  }
  .handle::before {
    content: '';
    position: absolute;
    inset: 0 4px;
    background: var(--line);
  }
  .top::before {
    inset: 4px 0;
  }
  .handle:is(:hover, :focus-visible, .dragging)::before {
    background: var(--accent);
    inset: 0 3px;
  }
  .top:is(:hover, :focus-visible, .dragging)::before {
    inset: 3px 0;
  }
</style>
