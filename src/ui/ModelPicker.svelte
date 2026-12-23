<script lang="ts">
  import { RefreshCw } from '@lucide/svelte'
  import { isOpenAI } from '../shared/profiles'
  import { maxRetries } from '../shared/retry'
  import type { Profile } from '../shared/api'
  import { api, getErrorReporter } from './utils'
  const reportError = getErrorReporter()
  let {
    connection,
    apiKey,
    actModel = $bindable(),
    planModel = $bindable(),
  }: {
    connection: Profile
    apiKey?: string
    actModel: string
    planModel: string
  } = $props()
  let modelTarget = $state<'model' | 'planModel'>('model')
  let models = $state<string[]>([]),
    status = $state(''),
    refresh = $state(0)
  $effect(() => {
    const current = connection
    models = []
    status = ''
    if (!/^https?:\/\//i.test(current.url)) return
    if (
      isOpenAI(URL.parse(current.url)) &&
      !(apiKey ?? current.keySet) &&
      !current.headers.some((h) => h.name.trim().toLowerCase() === 'authorization')
    )
      return
    const input = {
      id: current.id,
      url: current.url,
      headers: $state.snapshot(current.headers),
      key: apiKey,
    }
    if (input.headers.some((h) => !h.name.trim() || !(h.value ?? h.saved))) return
    void refresh
    let stale = false
    status = 'Looking for models…'
    let attempt = 0
    let timer = setTimeout(load, 550)
    async function load() {
      try {
        const ids = await api('models', input)
        if (stale) return
        if (!Array.isArray(ids)) {
          if (attempt === maxRetries) throw Error(ids.error)
          attempt++
          status = ids.error + ' · Retrying ' + attempt + ' of ' + maxRetries
          timer = setTimeout(load, ids.delay ?? 1000 * 2 ** attempt)
          return
        }
        models = ids
        status = ids.length
          ? ids.length + ' model' + (ids.length === 1 ? '' : 's') + ' available'
          : 'No models returned. Enter an ID below.'
      } catch (e) {
        if (!stale)
          status =
            'Model discovery failed (' + reportError(e, 'Model discovery') + '). Enter an ID manually.'
      }
    }
    return () => {
      stale = true
      clearTimeout(timer)
    }
  })
</script>

<div class="row heading">
  <small aria-live="polite">{status || 'Enter your connection details to find models.'}</small>
  <div class="grow"></div>
  <button
    type="button"
    class="icon"
    aria-label="Refresh models"
    title="Refresh models"
    disabled={!connection.url}
    onclick={() => refresh++}
  >
    <RefreshCw />
  </button>
</div>
<div class="pair">
  <label>
    Act model<input
      required
      onfocus={() => (modelTarget = 'model')}
      list="model-list"
      placeholder="Model ID"
      bind:value={actModel}
    />
  </label>
  <label>
    Plan model<input
      onfocus={() => (modelTarget = 'planModel')}
      list="model-list"
      placeholder="Same as Act"
      bind:value={planModel}
    />
  </label>
</div>
<datalist id="model-list">
  {#each models as model}<option value={model}></option>{/each}
</datalist>
{#if models.length}
  <div class="model-picker">
    {#each models as model}
      <button
        type="button"
        title={'Use ' + model + ' for ' + (modelTarget === 'model' ? 'Act' : 'Plan')}
        class:chosen={(modelTarget === 'model' ? actModel : planModel) === model}
        onclick={() => {
          if (modelTarget === 'model') actModel = model
          else planModel = model
        }}
      >
        {model}
      </button>
    {/each}
  </div>
{/if}
