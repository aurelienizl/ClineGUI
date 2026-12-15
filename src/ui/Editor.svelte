<script lang="ts">
  import { onMount } from 'svelte'
  import { EditorView, basicSetup } from 'codemirror'
  import { Compartment, type Text } from '@codemirror/state'
  import { openSearchPanel, gotoLine } from '@codemirror/search'
  import { detectLanguage, languageExtension, languages } from './languages'
  import { untrack } from 'svelte'
  import { oneDark } from '@codemirror/theme-one-dark'
  import { Search, WrapText, Save, X, RefreshCw, MessageSquarePlus, FileCode2 } from '@lucide/svelte'
  import { api, getErrorReporter, nameOf } from './utils'
  const reportError = getErrorReporter()
  let {
    path,
    light,
    close,
    attach,
    dirty = $bindable(false),
  }: {
    light: boolean
    path: string
    close: () => void
    attach: (text: string) => void
    dirty: boolean
  } = $props()
  const syntax = new Compartment(),
    theme = new Compartment(),
    wrap = new Compartment()
  let language = $state(untrack(() => detectLanguage(path)))
  let position = $state('Ln 1, Col 1'),
    wrapped = $state(false)
  $effect(() => {
    const palette = light ? [] : oneDark
    view?.dispatch({ effects: theme.reconfigure(palette) })
  })
  function setLanguage(name: string) {
    language = name
    view?.dispatch({ effects: syntax.reconfigure(languageExtension(name)) })
  }
  function toggleWrap() {
    wrapped = !wrapped
    view?.dispatch({ effects: wrap.reconfigure(wrapped ? EditorView.lineWrapping : []) })
  }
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
      position = 'Ln 1, Col 1'
      view = new EditorView({
        parent: mount,
        doc: text,
        extensions: [
          basicSetup,
          theme.of(light ? [] : oneDark),
          syntax.of(languageExtension(language)),
          wrap.of(wrapped ? EditorView.lineWrapping : []),
          EditorView.updateListener.of((u) => {
            if (u.selectionSet || u.docChanged) {
              const { head } = u.state.selection.main
              const line = u.state.doc.lineAt(head)
              position = 'Ln ' + line.number + ', Col ' + (head - line.from + 1)
            }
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
    if (e.ctrlKey && e.key === 's' && !document.querySelector('dialog[open]')) {
      e.preventDefault()
      void save()
    }
  }}
/>
<div class="editor">
  <header>
    <FileCode2 /><span class="truncate" title={path}>{nameOf(path)}{dirty ? ' •' : ''}</span>
    <div class="grow"></div>
    <button
      class="icon"
      title="Find and replace (Ctrl+F)"
      disabled={!loaded}
      onclick={() => view && openSearchPanel(view)}
    >
      <Search />
    </button>
    <button
      class="icon"
      title="Word wrap"
      aria-pressed={wrapped}
      class:chosen={wrapped}
      onclick={toggleWrap}
    >
      <WrapText />
    </button>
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
  <div class="row editor-info">
    <select
      aria-label="Syntax highlighting"
      value={language}
      onchange={(e) => setLanguage(e.currentTarget.value)}
    >
      <option>Plain text</option>
      {#each languages as mode}<option>{mode.name}</option>{/each}
    </select>
    <div class="grow"></div>
    <button title="Go to line (Alt+G)" disabled={!loaded} onclick={() => view && gotoLine(view)}>
      {position}
    </button>
    UTF-8
  </div>
</div>
