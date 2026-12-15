<script lang="ts">
  import { onMount } from 'svelte'
  import { Plus, RefreshCw, ArrowLeft, FileText, Trash2, ArrowUpRight } from '@lucide/svelte'
  import { api, getErrorReporter } from './utils'
  import type { Instruction, InstructionKind, InstructionAction, Scope } from '../shared/customization'
  let {
    kind,
    folder,
    insert,
    pending = $bindable(),
    dirty = $bindable(),
  }: {
    kind: InstructionKind
    folder: string
    insert: (command: string) => void
    pending: boolean
    dirty: boolean
  } = $props()
  const hints = {
    rule: 'Instructions Cline includes while working. Use them for project conventions.',
    skill: 'Guides Cline can load for specific tasks. You can also invoke them with /skill name.',
    workflow: 'Repeatable procedures you start from chat with /workflow name.',
  }
  const report = getErrorReporter()
  let items = $state<Instruction[]>([]),
    editing = $state(false),
    current = $state<Instruction>()
  let scope = $state<Scope>('workspace'),
    name = $state(''),
    body = $state(''),
    before = $state(''),
    error = $state('')
  function add() {
    name = ''
    scope = folder ? 'workspace' : 'global'
    body =
      kind === 'skill' ? '---\ndescription: Describe when Cline should use this skill.\n---\n\n' : ''
    current = undefined
    error = ''
    editing = true
  }
  function back() {
    if (dirty && !confirm('Discard unsaved changes?')) return
    dirty = editing = false
    current = undefined
    error = ''
  }
  async function run(request: InstructionAction) {
    if (pending) return
    pending = true
    error = ''
    try {
      const data = await api('instructions', request)
      items = data.items.filter((i) => i.kind === kind)
      dirty = false
      if (request.action === 'read') {
        current = items.find((i) => i.path === request.path)
        scope = current?.scope ?? 'global'
        before = body = data.content ?? ''
        editing = true
      } else back()
    } catch (e) {
      error = report(e, 'Instructions')
    } finally {
      pending = false
    }
  }
  function save() {
    if (current) void run({ action: 'save', scope, path: current.path, before, content: body })
    else void run({ action: 'create', kind, scope, name, content: body })
  }
  onMount(() => {
    void run({ action: 'list' })
  })
</script>

{#snippet scopePicker()}
  <label>
    Scope<select bind:value={scope} disabled={pending} onchange={() => (dirty = true)}>
      <option value="workspace" disabled={!folder}>Workspace</option><option value="global">
        Global
      </option>
    </select>
  </label>
{/snippet}
{#if editing}
  <section class="editing">
    <div class="row">
      <button disabled={pending} class="icon" aria-label="Back to list" onclick={back}>
        <ArrowLeft />
      </button><b>{current?.name ?? 'New ' + kind}</b>
    </div>
    {#if current}
      {#if current.managed}{@render scopePicker()}{/if}
      {#if current.scope !== scope}<small>
          Saving moves this file to {scope === 'global' ? 'your global library' : 'the workspace'}.
        </small>{/if}
      <small class="location">{current.path}</small>
      {#if !current.managed}<small>
          Imported from another directory. Edit the original file to change it.
        </small>{/if}
    {:else}
      <div class="pair">
        <label>
          File name<input placeholder="project-guide" bind:value={name} oninput={() => (dirty = true)} />
        </label>
        {@render scopePicker()}
      </div>
      <small>
        {scope === 'global' ? 'ClineGUI data folder' : '.cline'}/{kind}s/{name || 'name'}{kind ===
        'skill'
          ? '/SKILL.md'
          : '.md'}
      </small>
    {/if}
    <label class="body-field">
      Markdown<textarea
        bind:value={body}
        readonly={current && !current.managed}
        disabled={pending}
        oninput={() => (dirty = true)}
        spellcheck="false"
        placeholder={'Write your ' + kind + ' instructions here…'}></textarea>
    </label>
    {#if error}<p class="error">{error}</p>{/if}
  </section>
  <footer>
    {#if current?.managed}
      <button
        class="icon"
        aria-label={'Delete ' + kind}
        disabled={pending}
        onclick={() => {
          if (current && confirm('Delete ' + current.path + '?'))
            void run({ action: 'delete', path: current.path, before })
        }}
      >
        <Trash2 />
      </button>
      <button
        class="outline"
        disabled={pending || dirty}
        onclick={() =>
          current && run({ action: 'toggle', path: current.path, before, enabled: !current.enabled })}
      >
        {current.enabled ? 'Disable' : 'Enable'}
      </button>
    {/if}
    <div class="grow"></div>
    <button disabled={pending} onclick={back}>{current && !current.managed ? 'Back' : 'Cancel'}</button>
    {#if !current || current.managed}<button class="primary" disabled={pending || !dirty} onclick={save}>
        Save {kind}
      </button>{/if}
  </footer>
{:else}
  <section>
    <div class="row">
      <p>{hints[kind]}</p>
      <div class="grow"></div>
      <button
        class="icon"
        disabled={pending}
        aria-label="Refresh instructions"
        onclick={() => run({ action: 'list' })}
      >
        <RefreshCw />
      </button>
      <button class="primary" disabled={pending} onclick={add}><Plus />New {kind}</button>
    </div>
    {#each items as item (item.path)}
      <div class="row entry">
        <button
          class="item"
          title={item.path}
          disabled={pending}
          onclick={() => run({ action: 'read', path: item.path })}
        >
          <FileText /><span class="truncate">
            <b>{item.name}</b>
            {#if item.description}<small class="truncate">{item.description}</small>{/if}
            <small>
              {item.scope === 'workspace' ? 'Workspace' : 'Global'} · {item.enabled
                ? 'Enabled'
                : 'Disabled'}{item.managed ? '' : ' · Imported'}
            </small>
          </span>
        </button>
        {#if item.enabled && item.command}
          <button
            class="chosen"
            title="Insert command into chat"
            disabled={pending}
            onclick={() => insert('/' + item.command)}
          >
            /{item.command}<ArrowUpRight />
          </button>
        {/if}
      </div>
    {:else}<div class="blank">
        <FileText /><strong>{pending ? 'Loading…' : 'No ' + kind + 's found'}</strong>
      </div>{/each}
    {#if error}<p class="error">{error}</p>{/if}
  </section>
{/if}
