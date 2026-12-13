<script lang="ts">
  import { onMount } from 'svelte'
  import { EditorView, basicSetup } from 'codemirror'
  import type { Text } from '@codemirror/state'
  import { javascript } from '@codemirror/lang-javascript'
  import { markdown } from '@codemirror/lang-markdown'
  import { python } from '@codemirror/lang-python'
  import { oneDark } from '@codemirror/theme-one-dark'
  import { Save, X, RefreshCw, MessageSquarePlus, FileCode2 } from '@lucide/svelte'
  import { api, getErrorReporter, nameOf } from './utils'
  const reportError = getErrorReporter()
  let {
    path,
    close,
    attach,
    dirty = $bindable(false),
  }: { path: string; close: () => void; attach: (text: string) => void; dirty: boolean } = $props()
  let mount: HTMLDivElement,
    view: EditorView | undefined,
    original = '',
    savedDoc: Text,
    pending = $state(false),
    error = $state(''),
    loaded = $state(false)
  async function save() {
    if (!view || !dirty || pending) return
    pending = true
    const snapshot = view.state.doc
    const after = snapshot.toString().replace(/\n/g, original.includes('\r\n') ? '\r\n' : '\n')
    try {
      await api('write', { path, before: original, after })
      if (!mount?.isConnected) return
      original = after
      savedDoc = snapshot
      dirty = !view.state.doc.eq(snapshot)
      error = ''
    } catch (e) {
      error = reportError(e, 'Editor')
    } finally {
      pending = false
    }
  }
  function selection() {
    if (!view) return
    const { from, to } = view.state.selection.main
    attach('@' + path + (from === to ? '' : '\n' + view.state.sliceDoc(from, to) + '\n'))
  }
  async function load() {
    if (pending || (dirty && !confirm('Discard unsaved edits?'))) return
    pending = true
    const snapshot = view?.state.doc
    try {
      const text = await api('read', path)
      if (!mount?.isConnected || snapshot !== view?.state.doc) return
      original = text
      view?.destroy()
      const lang = /\.([jt]sx?|json)$/.test(path)
        ? javascript({ typescript: true, jsx: true })
        : path.endsWith('.py')
          ? python()
          : path.endsWith('.md')
            ? markdown()
            : []
      view = new EditorView({
        parent: mount,
        doc: text,
        extensions: [
          basicSetup,
          oneDark,
          lang,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) dirty = !u.state.doc.eq(savedDoc)
          }),
        ],
      })
      savedDoc = view.state.doc
      dirty = false
      error = ''
      loaded = true
    } catch (e) {
      error = reportError(e, 'Editor')
    } finally {
      pending = false
    }
  }
  onMount(() => {
    void load()
    return () => view?.destroy()
  })
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.ctrlKey && e.key === 's') {
      e.preventDefault()
      void save()
    }
  }}
/>
<div class="editor">
  <header>
    <FileCode2 /><span class="truncate" title={path}>{nameOf(path)}{dirty ? ' •' : ''}</span>
    <div class="grow"></div>
    <button class="icon" title="Add selection or path to chat" onclick={selection} disabled={!loaded}>
      <MessageSquarePlus />
    </button>
    <button class="icon" title="Reload" disabled={pending} onclick={load}><RefreshCw /></button>
    <button class="icon" title="Save (Ctrl+S)" disabled={!dirty || pending} onclick={save}>
      <Save />
    </button>
    <button class="icon" title="Close editor" onclick={close}><X /></button>
  </header>
  {#if error}<div class="error">{error}</div>{/if}
  <div class="code" bind:this={mount}></div>
</div>
