<script lang="ts">
  import { openAIBaseURL } from '../shared/profiles'
  import Popup from './Popup.svelte'
  import AdvancedSettings from './AdvancedSettings.svelte'
  import ModelPicker from './ModelPicker.svelte'
  import { untrack } from 'svelte'
  import { Plus, Trash2, KeyRound, Globe, SlidersHorizontal } from '@lucide/svelte'
  import type { Preferences, Profile } from '../shared/api'
  import { api, getErrorReporter } from './utils'
  const reportError = getErrorReporter()
  let {
    prefs,
    close,
    saved,
  }: { prefs: Preferences; close: () => void; saved: (prefs: Preferences) => void } = $props()
  const draft = $state<Preferences>(untrack(() => $state.snapshot(prefs)))
  const keys = $state<Record<string, string>>({})
  let error = $state(''),
    saving = $state(false)
  let profile = $derived(draft.profiles.find((p) => p.id === draft.selected))
  function add() {
    const id = crypto.randomUUID()
    draft.profiles.push({
      id,
      provider: 'openai-compatible',
      name: 'Connection ' + (draft.profiles.length + 1),
      url: '',
      model: '',
      planModel: '',
      advanced: { textOnly: false, imageInput: true },
      keySet: false,
      headers: [],
    })
    draft.selected = id
  }
  if (!draft.profiles.length) add()
  function changeAPI(p: Profile, provider: string) {
    if (provider !== 'openai-native' && provider !== 'openai-compatible') return
    p.provider = provider
    // Do not carry private credentials to a different discovery endpoint.
    p.url = provider === 'openai-native' ? openAIBaseURL : ''
    p.headers = []
    p.keySet = false
    keys[p.id] = ''
  }
  function remove() {
    delete keys[draft.selected]
    draft.profiles = draft.profiles.filter((p) => p.id !== draft.selected)
    draft.selected = draft.profiles[0]?.id ?? ''
  }
  async function save(e: SubmitEvent) {
    e.preventDefault()
    if (saving) return
    saving = true
    try {
      const result = await api('save', { ...$state.snapshot(draft), keys: $state.snapshot(keys) })
      saved(result)
    } catch (e) {
      error = reportError(e, 'Settings')
    } finally {
      saving = false
    }
  }
</script>

<Popup title="Settings" closeLabel="Close settings" {close} pending={saving}>
  <form onsubmit={save}>
    <section>
      <h3><Globe /> Model connection</h3>
      <div class="row">
        <select aria-label="Active profile" bind:value={draft.selected}>
          {#each draft.profiles as p}<option value={p.id}>{p.name}</option>{/each}
        </select>
        <button type="button" class="outline" onclick={add}><Plus /> Add</button>
        <button
          type="button"
          class="icon"
          disabled={!profile}
          onclick={remove}
          aria-label="Remove profile"
        >
          <Trash2 />
        </button>
      </div>
      {#if profile}
        {#key profile.id}
          <div class="pair">
            <label>Profile name<input required bind:value={profile.name} /></label>
            <label>
              API format<select
                value={profile.provider}
                onchange={(event) => profile && changeAPI(profile, event.currentTarget.value)}
              >
                <option value="openai-compatible">Chat Completions</option>
                <option value="openai-native">OpenAI Responses</option>
              </select>
            </label>
          </div>
          <label>
            Base URL<input
              type="url"
              required
              placeholder="https://server.example/v1"
              bind:value={profile.url}
            />
          </label>
          <label>
            API key
            <span class="row">
              <input
                type="password"
                autocomplete="off"
                placeholder={profile.keySet && keys[profile.id] === undefined
                  ? 'Saved ••••••••'
                  : 'Optional'}
                bind:value={keys[profile.id]}
              />
              {#if profile.keySet}<button
                  type="button"
                  class="outline"
                  onclick={() => (keys[draft.selected] = '')}
                >
                  Clear
                </button>{/if}
            </span>
          </label>
          <small>
            <KeyRound />{prefs.secure
              ? 'API keys and header values are encrypted on this device.'
              : 'No secure keyring detected. Keys and header values last until you quit.'}
          </small>
          <div class="row heading">
            Custom headers
            <div class="grow"></div>
            <button
              type="button"
              class="outline"
              onclick={() => profile?.headers.push({ name: '', saved: false })}
            >
              <Plus />Add header
            </button>
          </div>
          {#each profile.headers as row, i (row)}
            <div class="row header-input">
              <input
                aria-label="Header name"
                placeholder="Header name"
                oninput={(event) => {
                  if (event.currentTarget.value.trim().toLowerCase() !== row.name.trim().toLowerCase())
                    row.saved = false
                }}
                bind:value={row.name}
                required
              />
              <input
                type="password"
                aria-label="Header value"
                autocomplete="off"
                placeholder={row.saved ? 'Saved ••••••••' : 'Header value'}
                bind:value={row.value}
                required={!row.saved}
              />
              <button
                type="button"
                class="icon"
                aria-label="Remove header"
                onclick={() => profile?.headers.splice(i, 1)}
              >
                <Trash2 />
              </button>
            </div>
          {/each}
          <ModelPicker
            connection={profile}
            apiKey={keys[profile.id]}
            bind:actModel={profile.model}
            bind:planModel={profile.planModel}
          />
          <AdvancedSettings bind:options={profile.advanced} />
        {/key}
      {/if}
      <h3><SlidersHorizontal /> Preferences</h3>
      <div class="pair">
        <label>
          Tool approvals<select bind:value={draft.approval}>
            <option value="ask">Ask every time</option><option value="read">
              Auto-approve reads and waits
            </option><option value="all">Auto-approve all (YOLO)</option>
          </select>
        </label>
        <label>
          Appearance<select bind:value={draft.theme}>
            <option value="system">System</option><option value="dark">Dark</option><option
              value="light"
            >
              Light
            </option>
          </select>
        </label>
      </div>
      {#if draft.approval === 'all'}<small>
          Act can edit files and run commands without asking.
        </small>{/if}
      {#if error}<p class="error">{error}</p>{/if}
    </section>
    <footer>
      <button type="button" disabled={saving} onclick={close}>Cancel</button><button
        class="primary"
        disabled={saving}
      >
        Save settings
      </button>
    </footer>
  </form>
</Popup>
