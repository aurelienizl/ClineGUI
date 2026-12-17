<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { NotebookPen, X, Send, LockKeyhole } from '@lucide/svelte'
  import { instructionLimit, noteLimit, type Notes } from '../shared/task'
  import { api, getErrorReporter } from './utils'
  let {
    session,
    notes,
    pin = '',
    close,
    saved,
  }: {
    session?: string
    notes: Notes
    pin?: string
    close: () => void
    saved: (value: Notes) => void
  } = $props()
  const draft = $state(
    untrack(() => ({ ...notes, notebook: [notes.notebook, pin].filter(Boolean).join('\n\n') })),
  )
  const report = getErrorReporter()
  let dialog: HTMLDialogElement
  let pending = $state(false),
    error = $state('')
  onMount(() => dialog.showModal())
  function cancel() {
    if (
      !pending &&
      (JSON.stringify(notes) === JSON.stringify(draft) || confirm('Discard changes to task notes?'))
    )
      close()
  }
  async function save() {
    if (pending) return
    pending = true
    try {
      const value = $state.snapshot(draft)
      saved(session ? await api('notes', { session, save: value }) : value)
      close()
    } catch (e) {
      error = report(e, 'Task notes')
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
  aria-label="Task notebook"
>
  <form
    onsubmit={(e) => {
      e.preventDefault()
      void save()
    }}
  >
    <header>
      <h2 class="row"><NotebookPen /> Task notebook</h2>
      <button class="icon" aria-label="Close notebook" type="button" onclick={cancel}><X /></button>
    </header>
    <section>
      <h3>
        Task instructions <span class="grow"></span><small>
          {draft.instructions.length.toLocaleString()} / 8,000
        </small>
      </h3>
      <textarea
        maxlength={instructionLimit}
        rows="4"
        aria-label="Task instructions"
        placeholder="Goals, constraints and success criteria for this conversation…"
        bind:value={draft.instructions}></textarea>
      <small><Send /> Sent with each turn, even after compaction.</small>
      <h3>
        Notebook <span class="grow"></span><small>
          {draft.notebook.length.toLocaleString()} / 32,000
        </small>
      </h3>
      <textarea
        rows="9"
        maxlength={noteLimit}
        aria-label="Notebook"
        placeholder="Pin evidence from chat or record observations and decisions…"
        bind:value={draft.notebook}></textarea>
      <label class="checkbox">
        <input type="checkbox" bind:checked={draft.share} />Share notebook with the model on every turn
      </label>
      {#if !draft.share}<small>
          <LockKeyhole /> Notes stay in your local profile. Previously shared text may remain in history.
        </small>{/if}
      {#if draft.notebook.length > noteLimit}<div class="error">
          Shorten the pinned text before saving.
        </div>{/if}
      {#if error}<div class="error">{error}</div>{/if}
    </section>
    <footer>
      <small>
        {session
          ? 'Changes apply to the next turn.'
          : 'Saved with this task when you send the first prompt.'}
      </small>
      <div class="grow"></div>
      <button type="button" onclick={cancel}>Cancel</button><button
        class="primary"
        disabled={pending || draft.notebook.length > noteLimit}
      >
        Save notes
      </button>
    </footer>
  </form>
</dialog>

<style>
  textarea {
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
  textarea:focus {
    border-color: var(--accent);
  }
  small {
    font-weight: 400;
  }
  h3 small,
  footer small {
    margin: 0;
  }
</style>
