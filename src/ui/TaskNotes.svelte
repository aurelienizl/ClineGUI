<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { NotebookPen, X, KeyRound, Plus, Trash2, Search } from '@lucide/svelte'
  import { instructionLimit, normalizeKey, validateNotes, type Notes } from '../shared/task'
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
  let dialog: HTMLDialogElement
  let query = $state(''),
    error = $state(''),
    pending = $state(false)
  const filter = $derived(normalizeKey(query))
  const conflict = $derived(notes.revision !== draft.revision)
  // Match on search changes. Editing the matching text must keep the row focused.
  const matches = (query: string, ...fields: string[]) =>
    fields.some((text) => normalizeKey(text).includes(query))
  const facts = $derived(
    draft.entries.filter((row) => matches(filter, ...untrack(() => [row.key, row.value]))),
  )
  const logins = $derived(
    draft.passwords.filter((row) => matches(filter, ...untrack(() => [row.host, String(row.port)]))),
  )
  const unchanged = () => JSON.stringify(original) === JSON.stringify(draft)
  $effect(() => {
    if (conflict && unchanged()) {
      original = $state.snapshot(notes)
      draft = structuredClone(original)
    }
  })
  onMount(() => {
    dialog.showModal()
    if (pin) addEntry(pin, 'Pin')
  })
  function cancel() {
    if (!pending && (unchanged() || confirm('Discard changes to task notes?'))) close()
  }
  async function focus(selector: string) {
    query = ''
    await tick()
    const field = dialog.querySelector<HTMLInputElement>(selector)
    field?.focus()
    field?.select()
    field?.scrollIntoView({ block: 'center' })
  }
  function addEntry(value = '', label = '') {
    let key = label
    if (label)
      for (let i = 2; draft.entries.some((row) => normalizeKey(row.key) === normalizeKey(key)); i++)
        key = label + ' ' + i
    draft.entries.unshift({ key, value })
    void focus('.fact input')
  }
  function addLogin() {
    draft.passwords.unshift({ host: '', port: 22, value: '' })
    void focus('.login input')
  }
  async function save() {
    if (pending || conflict) return
    pending = true
    try {
      const value = $state.snapshot(draft)
      validateNotes(value)
      if (value.passwords.some((row) => !row.value && row.saved === undefined))
        throw Error('Provide a password for each new SSH destination.')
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
  aria-label="Task notebook"
>
  <form
    autocomplete="off"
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
          Sent on every turn · {draft.instructions.length.toLocaleString()} / 8,000
        </small>
      </h3>
      <textarea
        maxlength={instructionLimit}
        rows="2"
        aria-label="Task instructions"
        placeholder="Goals, constraints and success criteria for this conversation…"
        bind:value={draft.instructions}></textarea>

      <div class="toolbar row">
        <div class="lookup grow">
          <Search /><input
            type="search"
            aria-label="Search notebook"
            placeholder="Find a key, value or SSH host"
            bind:value={query}
          />
        </div>
        <button type="button" onclick={() => addEntry()}><Plus />Add entry</button>
        <button type="button" onclick={addLogin}><KeyRound />SSH password</button>
      </div>
      <h3>Shared entries <span>{draft.entries.length}</span></h3>
      <small>
        Both you and the model can edit these facts. Values are sent to the model. Keep secrets out of
        this table.
      </small>
      {#if facts.length}
        <div class="fact labels"><span>Key</span><span>Value</span></div>
        {#each facts as row (row)}
          <div class="fact">
            <input
              aria-label="Entry key"
              maxlength="120"
              placeholder="e.g. API version"
              bind:value={row.key}
            />
            <textarea rows="1" aria-label="Entry value" placeholder="e.g. 3.2.1" bind:value={row.value}
            ></textarea>
            <button
              type="button"
              class="icon"
              aria-label={'Remove entry ' + row.key}
              onclick={() => draft.entries.splice(draft.entries.indexOf(row), 1)}
            >
              <Trash2 />
            </button>
          </div>
        {/each}
      {:else if !filter}<button class="empty" type="button" onclick={() => addEntry()}>
          <Plus />Record a user, version or finding
        </button>{/if}
      {#if logins.length}
        <h3><KeyRound /> SSH passwords</h3>
        <small>
          Only the login and port are shared. {secure
            ? 'Passwords are encrypted on this device.'
            : 'System keyring unavailable. New passwords last until the app closes.'}
        </small>
        <div class="login labels"><span>User and host</span><span>Port</span><span>Password</span></div>
        {#each logins as row (row)}
          <div class="login">
            <input
              aria-label="SSH destination"
              placeholder="user@host"
              readonly={row.saved !== undefined}
              bind:value={row.host}
            />
            <input
              type="number"
              aria-label="SSH port"
              min="1"
              max="65535"
              readonly={row.saved !== undefined}
              bind:value={row.port}
            />
            <input
              type="password"
              aria-label="SSH password value"
              autocomplete="new-password"
              placeholder={row.saved
                ? 'Saved · type to replace'
                : row.saved === false
                  ? 'Unavailable · re-enter'
                  : 'Enter password'}
              bind:value={row.value}
            />
            <button
              class="icon"
              type="button"
              aria-label={'Remove login ' + row.host}
              onclick={() => draft.passwords.splice(draft.passwords.indexOf(row), 1)}
            >
              <Trash2 />
            </button>
          </div>
        {/each}
      {/if}
      {#if filter && !facts.length && !logins.length}<p>No matching entries</p>{/if}
      {#if draft.privateNote}
        <details>
          <summary>Previous private notes · only visible to you</summary>
          <pre>{draft.privateNote}</pre>
          <button
            type="button"
            onclick={() => {
              addEntry(draft.privateNote, 'Imported notes')
              delete draft.privateNote
            }}
          >
            Move to shared entries
          </button>
        </details>
      {/if}
    </section>
    {#if conflict}<div class="error" role="alert">
        The notebook changed. Copy your edits and reopen it to see the latest entries.
      </div>
    {:else if error}<div class="error" role="alert">{error}</div>{/if}
    <footer>
      <small>
        {session
          ? 'Instructions and SSH changes apply next turn.'
          : 'Saved with this task when you send the first prompt.'}
      </small>
      <div class="grow"></div>
      <button type="button" onclick={cancel}>Cancel</button><button
        class="primary"
        disabled={pending || conflict}
      >
        Save notes
      </button>
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(780px, 94vw);
  }
  textarea {
    font-size: 13px;
    display: block;
    width: 100%;
    padding: 8px 10px;
    line-height: 1.5;
    border: 1px solid var(--edge);
    border-radius: 7px;
    resize: vertical;
    min-height: 37px;
    background: var(--bg);
  }
  textarea:focus {
    border-color: var(--accent);
  }
  .fact textarea {
    field-sizing: content;
    max-height: 160px;
  }
  .toolbar {
    position: sticky;
    top: 0;
    padding: 16px 0 12px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
    z-index: 1;
  }
  .toolbar button {
    background: var(--tint);
    color: var(--accent);
  }
  .toolbar button:hover,
  .empty:hover {
    background: var(--hover);
  }
  .lookup {
    position: relative;
    min-width: 0;
  }
  .lookup input {
    padding-left: 34px;
  }
  .lookup :global(svg) {
    position: absolute;
    top: 10px;
    left: 10px;
    color: var(--sub);
  }
  .fact,
  .login {
    display: grid;
    align-items: start;
    gap: 8px;
    margin-top: 6px;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) 32px;
  }
  .login {
    grid-template-columns: minmax(0, 1fr) 90px minmax(0, 1.1fr) 32px;
  }
  .labels {
    color: var(--sub);
    font-size: 12px;
    margin: 12px 0 4px;
  }
  .empty {
    width: 100%;
    margin-top: 14px;
    padding: 14px;
    border: 1px dashed var(--edge);
  }
  h3 {
    margin: 16px 0 6px;
  }
  h3 span {
    color: var(--sub);
    font-weight: 400;
  }
  small {
    font-weight: 400;
    margin: 0;
    font-size: 12px;
  }
  details {
    margin-top: 18px;
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
