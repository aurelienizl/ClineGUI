<script lang="ts">
  import Popup from './Popup.svelte'
  import { onDestroy, tick, untrack } from 'svelte'
  import type { LineRange } from '../shared/citation'
  import { EditorView, basicSetup } from 'codemirror'
  import { Compartment, type Text } from '@codemirror/state'
  import { openSearchPanel, gotoLine } from '@codemirror/search'
  import { detectLanguage, languageExtension, languages } from './languages'
  import { oneDark } from '@codemirror/theme-one-dark'
  import { Search, WrapText, Save, RefreshCw, MessageSquarePlus } from '@lucide/svelte'
  import { api, getErrorReporter, nameOf } from './utils'
  const reportError = getErrorReporter()
  let {
    path,
    visible,
    range,
    light,
    close,
    attach,
    dirty = $bindable(false),
  }: {
    visible: boolean
    light: boolean
    path: string
    range?: LineRange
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
  let lineError = $state('')
  $effect(() => {
    if (visible) void activate()
  })
  async function activate() {
    await tick()
    if (!visible) return
    lineError = ''
    // The model or another program may have changed the file while the dialog was hidden.
    if (!dirty) await load()
    if (!visible || !view || !mount?.isConnected) return
    view.requestMeasure()
    view.focus()
    if (!range) return
    const doc = view.state.doc
    if (range.end > doc.lines) {
      lineError = 'The linked lines no longer exist in this file.'
      return
    }
    const from = doc.line(range.start).from
    const to = range.end === range.start ? from : doc.line(range.end).to
    view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    })
  }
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
      error = ''
      if (view && !dirty && text === original) return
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
      loaded = true
    } catch (e) {
      error = reportError(e, 'Editor')
    } finally {
      pending = false
    }
  }
  onDestroy(() => view?.destroy())
</script>

<svelte:window
  onkeydown={(e) => {
    if (visible && e.ctrlKey && e.key === 's') {
      e.preventDefault()
      void save()
    }
  }}
/>
<Popup title="File editor" variant="editor" closeLabel="Close editor" {close} {visible} {pending}>
  {#snippet actions()}
    <span class="truncate" title={path}>{nameOf(path)}{dirty ? ' •' : ''}</span>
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
  {/snippet}
  {#if error || lineError}<div class="error" role="alert">{error || lineError}</div>{/if}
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
</Popup>
