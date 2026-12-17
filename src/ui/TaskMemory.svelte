<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { NotebookPen, X, ListTree, Braces, FileText } from '@lucide/svelte'
  import { instructionLimit, noteLimit, validateNotes, type Notes } from '../shared/task'
  import TaskValues from './TaskValues.svelte'
  import { api, reason } from './utils'
  let {
    session,
    notes,
    pin = '',
    secure,
    close,
    saved,
  }: {
    session?: string
    notes: Notes
    pin?: string
    secure: boolean
    close: () => void
    saved: (value: Notes) => void
  } = $props()
  let original = untrack(() => $state.snapshot(notes))
  let draft = $state(structuredClone(original))
  let dialog: HTMLDialogElement,
    editor = $state<HTMLTextAreaElement>()
  let values = $state(false),
    error = $state(''),
    pending = $state(false)
  const headings = $derived([...draft.markdown.matchAll(/^#{1,6}[ \t]+(.+)$/gm)])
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
  async function save() {
    if (pending || conflict) return
    pending = true
    try {
      const value = $state.snapshot(draft)
      validateNotes(value)
      if (value.secrets.some((row) => !row.value && row.saved === undefined))
        throw Error('Provide a value for each new secret.')
      const next = session ? await api('notes', { session, save: value }) : value
      if (next.revision >= notes.revision) saved(next)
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
      <button class="icon" aria-label="Close task memory" type="button" onclick={cancel}><X /></button>
    </header>
    <nav class="row" aria-label="Task memory views">
      <button type="button" aria-pressed={!values} onclick={() => (values = false)}>
        <FileText />Notebook
      </button>
      <button type="button" aria-pressed={values} onclick={() => (values = true)}>
        <Braces />Variables &amp; secrets <span>{draft.variables.length + draft.secrets.length}</span>
      </button>
    </nav>
    {#if values}
      <section><TaskValues bind:draft {secure} /></section>
    {:else}
      <section>
        <div class="summary row">
          <small>Shared Markdown · Editable by you and the model</small><span class="grow"></span><small>
            {draft.markdown.length.toLocaleString()} / 64,000
          </small>
        </div>
        <div class="document">
          {#if headings.length}
            <div class="outline">
              <small><ListTree />Outline</small>
              {#each headings as heading}
                <button
                  type="button"
                  title={heading[1]}
                  onclick={() => jump(heading.index, heading[0].length)}
                >
                  {heading[1]}
                </button>
              {/each}
            </div>
          {/if}
          <textarea
            bind:this={editor}
            maxlength={noteLimit}
            aria-label="Shared notebook"
            placeholder={'## Findings\nRecord observations, versions and decisions here.\n\n## Next steps\n- [ ] Verify the fix'}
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
        {#if draft.privateNote}
          <details>
            <summary>Previous private notes · only visible to you</summary>
            <pre>{draft.privateNote}</pre>
            <button
              type="button"
              onclick={() => {
                if (draft.privateNote) void append(draft.privateNote)
                delete draft.privateNote
              }}
            >
              Move to shared notebook
            </button>
          </details>
        {/if}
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
        disabled={pending || conflict}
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
    border-radius: 6px;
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
  .outline {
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
    border-radius: 8px;
    resize: vertical;
    min-height: 74px;
    background: var(--bg);
  }
  .document textarea {
    height: clamp(210px, 42vh, 480px);
    line-height: 1.7;
    font-family: monospace;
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
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
