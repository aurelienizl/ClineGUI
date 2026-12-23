<script lang="ts">
  import { Terminal } from '@xterm/xterm'
  import { FitAddon } from '@xterm/addon-fit'
  import '@xterm/xterm/css/xterm.css'
  import Popup from './Popup.svelte'
  import { onMount, tick } from 'svelte'
  import { Square, MessageSquarePlus } from '@lucide/svelte'
  import { api, getErrorReporter } from './utils'
  const reportError = getErrorReporter()
  let {
    light,
    visible,
    close,
    endShell,
    attach,
  }: {
    light: boolean
    visible: boolean
    close: () => void
    endShell: () => void
    attach: (text: string) => void
  } = $props()
  let mount: HTMLDivElement
  let term: Terminal
  let selected = $state(false)
  function attachOutput() {
    if (term.hasSelection()) {
      attach(term.getSelection())
      return
    }
    const buffer = term.buffer.active
    let output = ''
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i)
      if (!line) continue
      if (i && !line.isWrapped) output += '\n'
      output += line.translateToString(!buffer.getLine(i + 1)?.isWrapped)
    }
    attach(output.trimEnd())
  }
  function palette() {
    const css = getComputedStyle(mount)
    const color = (name: string) => css.getPropertyValue(name).trim()
    return {
      background: color('--code'),
      foreground: color('--ink'),
      cursor: color('--accent'),
      cursorAccent: color('--bg'),
      selectionBackground: light ? '#00000033' : '#ffffff33',
    }
  }
  $effect(() => {
    const theme = palette()
    if (term) term.options.theme = theme
  })
  $effect(() => {
    if (visible)
      void tick().then(() => {
        if (visible && mount?.isConnected) term.focus()
      })
  })
  onMount(() => {
    term = new Terminal({
      fontSize: 13,
      scrollback: 4000,
      fontFamily: getComputedStyle(mount).getPropertyValue('--mono'),
      minimumContrastRatio: 4.5,
      theme: palette(),
      cursorBlink: true,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(mount)
    // Keep Escape available to full-screen terminal programs.
    term.attachCustomKeyEventHandler(
      (event) => event.key !== 'Escape' || term.buffer.active.type === 'alternate',
    )
    term.onSelectionChange(() => (selected = term.hasSelection()))
    fit.fit()
    const unsubscribe = window.desktop.output((chunk) =>
      chunk === null ? endShell() : term.write(chunk),
    )
    const report = (e: unknown) => term.writeln(reportError(e, 'Terminal'))
    api('terminal', { action: 'open', cols: term.cols, rows: term.rows }).catch(report)
    term.onData((data) => api('terminal', { action: 'write', data }).catch(report))
    term.onResize(({ cols, rows }) => api('terminal', { action: 'resize', cols, rows }).catch(report))
    const observer = new ResizeObserver(() => {
      if (mount.clientHeight) fit.fit()
    })
    observer.observe(mount)
    return () => {
      unsubscribe()
      observer.disconnect()
      term.dispose()
      void api('terminal', { action: 'close' }).catch((e) => reportError(e, 'Terminal'))
    }
  })
</script>

<Popup title="Terminal" variant="terminal" closeLabel="Close terminal" {close} {visible}>
  {#snippet actions()}
    <div class="grow"></div>
    <button
      title={selected ? 'Add selected output to chat' : 'Add all retained terminal output to chat'}
      onmousedown={(e) => e.preventDefault()}
      onclick={attachOutput}
    >
      <MessageSquarePlus />{selected ? 'Add selection' : 'Add output to chat'}
    </button>
    <button title="End shell" onclick={endShell}><Square />End shell</button>
  {/snippet}
  <div class="console" bind:this={mount}></div>
</Popup>
