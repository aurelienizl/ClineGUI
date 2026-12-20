<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import {
    NotebookPen,
    X,
    ListTree,
    Braces,
    FileText,
    History,
    Undo2,
    PanelRightOpen,
  } from '@lucide/svelte'
  import { headings } from '../shared/notebook'
  import {
    instructionLimit,
    noteLimit,
    validateNotes,
    type Notes,
    type NotebookVersion,
  } from '../shared/task'
  import TaskValues from './TaskValues.svelte'
  import { api, reason } from './utils'
  let {
    session,
    notes,
    pin = '',
    close,
    dock,
    saved,
  }: {
    session?: string
    notes: Notes
    pin?: string
    dock: () => void
    close: () => void
    saved: (value: Notes) => void
  } = $props()
  let original = untrack(() => $state.snapshot(notes))
  let draft = $state(structuredClone(original))
  let dialog: HTMLDialogElement,
    editor = $state<HTMLTextAreaElement>()
  let view = $state<'notebook' | 'variables' | 'history'>('notebook')
  let revisions = $state<NotebookVersion[]>([])
  let selected = $state(0)
  async function history() {
    if (!session) return
    pending = true
    try {
      revisions = await api('notebookHistory', { session })
      selected = 0
      view = 'history'
    } catch (e) {
      error = reason(e)
    } finally {
      pending = false
    }
  }
  function restore() {
    const version = revisions[selected]
    if (!version) return
    if (
      original.markdown !== draft.markdown &&
      !confirm('Replace your unsaved notebook edits with this version?')
    )
      return
    draft.markdown = version.markdown
    view = 'notebook'
  }
  let error = $state(''),
    pending = $state(false)
  const outline = $derived(headings(draft.markdown))
  const conflict = $derived(notes.revision !== draft.revision)
  const unchanged = () => JSON.stringify(original) === JSON.stringify(draft)
  $effect(() => {
    if (conflict && unchanged()) {
      original = $state.snapshot(notes)
      draft = structuredClone(original)
    }
  })
  onMount(() => {
    dialog.showModal()
    if (pin) append(pin)
  })
  async function append(text: string) {
    draft.markdown = [draft.markdown, text].filter(Boolean).join('\n\n')
    await tick()
    if (!editor) return
    editor.focus()
    editor.setSelectionRange(draft.markdown.length, draft.markdown.length)
    editor.scrollTop = editor.scrollHeight
  }
  function jump(index: number, length: number) {
    if (!editor) return
    editor.focus()
    editor.setSelectionRange(index, index + length)
    // Measure the wrapped lines before this heading with the editor's own styles.
    const copy = editor.cloneNode() as HTMLTextAreaElement
    copy.style.cssText =
      'position:absolute;visibility:hidden;height:0;min-height:0;width:' + editor.offsetWidth + 'px;'
    copy.value = draft.markdown.slice(0, index)
    editor.after(copy)
    editor.scrollTop = copy.scrollHeight - 60
    copy.remove()
  }
  function cancel() {
    if (!pending && (unchanged() || confirm('Discard changes to task memory?'))) close()
  }
  async function save(show = false) {
    if (pending || conflict) return
    pending = true
    try {
      const value = validateNotes($state.snapshot(draft))
      const next = session ? await api('notes', { session, save: value }) : value
      if (next.revision >= notes.revision) saved(next)
      if (show) dock()
      close()
    } catch (e) {
      error = reason(e)
    } finally {
      pending = false
    }
  }
</script>

<dialog
  bind:this={dialog}
  oncancel={(event) => {
    event.preventDefault()
    cancel()
  }}
  aria-label="Task memory"
>
  <form
    autocomplete="off"
    onsubmit={(e) => {
      e.preventDefault()
      void save()
    }}
  >
    <header>
      <h2 class="row"><NotebookPen /> Task memory</h2>
      <div class="grow"></div>
      <button
        type="button"
        disabled={pending || conflict}
        onclick={() => {
          if (unchanged()) {
            dock()
            close()
          } else void save(true)
        }}
      >
        <PanelRightOpen />{unchanged() ? 'Show beside chat' : 'Save and show beside chat'}
      </button>
      <button class="icon" aria-label="Close task memory" type="button" onclick={cancel}><X /></button>
    </header>
    <nav class="row" aria-label="Task memory views">
      <button type="button" aria-pressed={view === 'notebook'} onclick={() => (view = 'notebook')}>
        <FileText />Notebook
      </button>
      <button type="button" aria-pressed={view === 'variables'} onclick={() => (view = 'variables')}>
        <Braces />Variables <span>{draft.variables.length}</span>
      </button>
      <button
        type="button"
        disabled={!session || pending}
        aria-pressed={view === 'history'}
        onclick={history}
      >
        <History />History
      </button>
    </nav>
    {#if view === 'history'}
      <section>
        {#if revisions.length}
          <small>Previous notebook versions · Restoring only changes the Markdown draft.</small>
          <div class="versions">
            <div class="choices">
              {#each revisions as version, i}
                <button type="button" class:active={selected === i} onclick={() => (selected = i)}>
                  <b>
                    Before {version.changedBy === 'you' ? 'your edit' : 'Cline’s edit'} · v{version.revision}
                  </b>
                  <small>{new Date(version.changedAt).toLocaleString()}</small>
                </button>
              {/each}
            </div>
            <pre>{revisions[selected]?.markdown || 'Empty notebook'}</pre>
          </div>
          <button type="button" class="outline" onclick={restore}>
            <Undo2 />{selected === 0 ? 'Undo last notebook change' : 'Restore this version'}
          </button>
        {:else}<p>Previous versions appear after you or Cline change the notebook.</p>{/if}
      </section>
    {:else if view === 'variables'}
      <section><TaskValues bind:draft /></section>
    {:else}
      <section>
        <div class="summary row">
          <small>Shared Markdown · Editable by you and the model</small><span class="grow"></span><small>
            {draft.markdown.length.toLocaleString()} / 64,000
          </small>
        </div>
        <div class="document">
          {#if outline.length}
            <div class="outline">
              <small><ListTree />Outline</small>
              {#each outline as heading}
                <button
                  type="button"
                  title={heading.title}
                  onclick={() => jump(heading.start, heading.body - heading.start)}
                >
                  {heading.title}
                </button>
              {/each}
            </div>
          {/if}
          <textarea
            bind:this={editor}
            maxlength={noteLimit}
            aria-label="Shared notebook"
            placeholder={'## Current state\nWhat are we working on?\n\n## Confirmed findings\nRecord evidence and references here.\n\n## Decisions\n\n## Remaining work'}
            bind:value={draft.markdown}></textarea>
        </div>
        <details open={!!draft.instructions}>
          <summary>Task instructions · Only you can edit</summary>
          <textarea
            rows="3"
            maxlength={instructionLimit}
            aria-label="Task instructions"
            placeholder="Goals, constraints and success criteria for this conversation…"
            bind:value={draft.instructions}></textarea>
          <small>
            Sent on every turn, even after compaction · {draft.instructions.length.toLocaleString()} / 8,000
          </small>
        </details>
      </section>
    {/if}
    {#if conflict}<div class="error" role="alert">
        Task memory changed. Copy your edits and reopen it to see the latest version.
      </div>
    {:else if error}<div class="error" role="alert">{error}</div>{/if}
    <footer>
      <small>
        {session
          ? 'Saved for this conversation only.'
          : 'Saved with this task when you send the first prompt.'}
      </small>
      <div class="grow"></div>
      <button type="button" onclick={cancel}>Cancel</button><button
        class="primary"
        disabled={pending || conflict || view === 'history'}
      >
        Save changes
      </button>
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(870px, 94vw);
  }
  nav {
    border-bottom: 1px solid var(--edge);
    padding: 0 22px;
    gap: 18px;
  }
  nav button {
    border-radius: 0;
    padding: 13px 2px;
    border-bottom: 2px solid transparent;
  }
  nav button[aria-pressed='true'] {
    color: var(--accent);
    border-color: var(--accent);
  }
  nav span {
    background: var(--hover);
    color: var(--sub);
    padding: 0 6px;
    border-radius: var(--radius);
    font-size: 12px;
  }
  section {
    padding-top: 16px;
  }
  .summary {
    margin-bottom: 12px;
  }
  small {
    margin: 0;
    font-size: 12px;
  }
  .document {
    display: flex;
    gap: 12px;
  }
  .versions {
    display: grid;
    grid-template-columns: minmax(150px, 30%) 1fr;
    gap: 14px;
    height: 40vh;
    margin: 12px 0;
  }
  .choices,
  .versions pre {
    overflow: auto;
  }
  .choices button {
    display: block;
    width: 100%;
    text-align: left;
    white-space: normal;
    margin-bottom: 6px;
  }
  .versions pre {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    border-radius: var(--radius);
    background: var(--bg);
  }
  .document .outline {
    border-right: 1px solid var(--line);
    padding-right: 10px;
    width: 20%;
    max-height: 42vh;
    overflow: auto;
    flex-shrink: 0;
  }
  .outline small {
    margin: 6px;
  }
  .outline button {
    display: block;
    width: 100%;
    text-align: left;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  textarea {
    font-size: 13px;
    display: block;
    width: 100%;
    padding: 12px;
    line-height: 1.55;
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    resize: vertical;
    min-height: 74px;
    background: var(--bg);
  }
  .document textarea {
    height: clamp(210px, 42vh, 480px);
    line-height: 1.7;
    font-family: var(--mono);
  }
  textarea:focus {
    border-color: var(--accent);
  }
  details {
    margin-top: 16px;
  }
  details textarea {
    margin: 9px 0;
  }
  summary {
    cursor: pointer;
    color: var(--sub);
    font-weight: 500;
  }
</style>
