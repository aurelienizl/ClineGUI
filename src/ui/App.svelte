<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { version } from '../../package.json'
  import { containsCredential, credentialWarning } from '../shared/credentials'
  import { blankNotes } from '../shared/task'
  import { NotebookPen, Activity } from '@lucide/svelte'
  import TaskMemory from './TaskMemory.svelte'
  import TaskOutput from './TaskOutput.svelte'
  import ContextUsage from './ContextUsage.svelte'
  import { recordUsage } from '../shared/usage'
  import Welcome from './Welcome.svelte'
  import Composer from './Composer.svelte'
  import ResizablePane from './ResizablePane.svelte'
  import FileBrowser from './FileBrowser.svelte'
  import {
    Terminal as Shell,
    ArrowUpRight,
    ChevronDown,
    ChevronRight,
    Files,
    FolderOpen,
    History,
    PanelLeft,
    Plus,
    Settings2,
    Blocks,
    ShieldCheck,
  } from '@lucide/svelte'
  import { api, nameOf, reason, setErrorReporter } from './utils'
  import type { Task, Message, ChatError, Interaction, Usage, EventData, Turn } from '../shared/api'
  import Settings from './Settings.svelte'
  import TaskHistory from './TaskHistory.svelte'
  import TaskInspector from './TaskInspector.svelte'
  import { finishAgent, updateAgent, type AgentRun } from '../shared/agents'
  import Thread from './Thread.svelte'
  import { requestFailure } from '../shared/errors'
  import { defaultPreferences } from '../shared/profiles'

  let inspection = $state.raw<AgentRun | 'notebook'>()
  let notes = $state(blankNotes())
  let runningJobs = $state<Record<string, number>>({})
  let notebook = $state<string>(),
    outputs = $state<string>()
  function pin(text: string) {
    outputs = undefined
    notebook = text
  }
  let prefs = $state(defaultPreferences())
  let profile = $derived(prefs.profiles.find((p) => p.id === prefs.selected))
  let session = $state<string>(),
    tasks = $state<Task[]>([]),
    messages = $state<Message[]>([])
  const count = $derived(session ? (runningJobs[session] ?? 0) : 0)
  let reviews = $state<Interaction[]>([])
  let mode = $state<Turn['mode']>('act'),
    usage = $state<Usage>({ totals: {} }),
    text = $state(''),
    query = $state('')
  let streamIndex = $state(-1)
  let retry = $state<ChatError>()
  let stopping = false
  let turnStarted = false
  let sentIndex = -1
  let editing = $state<{ index: number; draft: string }>()
  let thread = $state<ReturnType<typeof Thread>>()
  let composer: ReturnType<typeof Composer>
  let historyPanel = $state<ReturnType<typeof TaskHistory>>()
  let customization = $state<Promise<typeof import('./Customize.svelte')>>()
  let settings = $state(false),
    busy = $state(false),
    rail = $state(true),
    files = $state(false),
    dirty = $state(false),
    loading = $state(false)
  let browser = $state<ReturnType<typeof FileBrowser>>()
  let path = $state('')
  const darkMode = new MediaQuery('(prefers-color-scheme: dark)')
  const light = $derived(prefs.theme === 'system' ? !darkMode.current : prefs.theme === 'light')
  let selectedTask = $derived(tasks.find((t) => t.id === session))
  let title = $derived(
    selectedTask?.title || messages.find((row) => row.role === 'user')?.text || 'New task',
  )
  let editor = $state<Promise<typeof import('./Editor.svelte')>>()
  let terminal = $state<Promise<typeof import('./Terminal.svelte')>>()
  let terminalVisible = $state(false)
  const minChat = 370
  const minEditor = 310
  const minWorkspaceHeight = 400 // Includes the header, chat controls and status bar.
  let width = $state(window.innerWidth)
  let height = $state(window.innerHeight)
  let bodyWidth = $state(window.innerWidth)
  async function toggleTerminal() {
    if (!prefs.folder && !(await chooseWorkspace())) return
    terminal ??= import('./Terminal.svelte')
    terminalVisible = !terminalVisible
  }
  function fail(error: unknown, label = 'Error') {
    const text = reason(error)
    const previous = messages.at(-1)
    if (previous?.role !== 'error' || previous.text !== text || previous.label !== label)
      messages.push({ role: 'error', label, text })
    return text
  }
  setErrorReporter(fail)

  function endRetry() {
    if (!retry) return
    retry.state = stopping ? 'stopped' : 'recovered'
    retry.label = stopping ? 'Retry cancelled' : 'Reconnected'
    retry = undefined
  }

  function turnFailed(error: unknown) {
    const failure = requestFailure(reason(error), turnStarted)
    if (retry) Object.assign(retry, failure, { label: 'Retry failed' })
    else messages.push(failure)
    retry = undefined
  }

  let historyRequest = 0
  async function refreshHistory() {
    const request = ++historyRequest
    try {
      const result = await api('history', undefined)
      if (request === historyRequest) tasks = result
    } catch (e) {
      if (request === historyRequest) fail(e)
    }
  }
  const activeTools = new Map<string, number>()
  let compactionRow = -1
  function receive(e: EventData) {
    if (e.kind === 'withdraw') reviews = reviews.filter((item) => item.id !== e.id)
    if (e.kind === 'agent') {
      const run = messages[activeTools.get(e.id) ?? -1]?.agent
      if (run) updateAgent(run, e)
    }
    if (e.kind === 'notebook' && e.session === session && e.notes.revision >= notes.revision)
      notes = e.notes
    if (e.kind === 'jobs') {
      if (e.count) runningJobs[e.session] = e.count
      else delete runningJobs[e.session]
    }
    if (e.kind === 'session') {
      session = e.id
      turnStarted = true
      const sent = messages[sentIndex]
      if (sent?.role === 'user') sent.sourceIndex = e.sourceIndex
      if (editing && e.retainedUsage) {
        messages.splice(editing.index, sentIndex - editing.index)
        usage = e.retainedUsage
        editing = undefined
        tick().then(() => thread?.bottom())
      }
    }
    if (e.kind === 'retry' && !stopping) {
      if (!retry) {
        retry = { role: 'error', label: '', state: 'retrying', text: e.text }
        messages.push(retry)
      }
      retry.label = 'Retrying · ' + e.attempt + ' of ' + e.maxRetries
      retry.text = e.text
    }
    if (e.kind === 'append') {
      if (e.message.role !== 'error') endRetry()
      if (e.completed) {
        const row = messages[activeTools.get(e.completed) ?? -1]
        if (row?.role === 'tool') {
          row.progress = undefined
          row.durationMs = e.durationMs
        }
        activeTools.delete(e.completed)
        if (row?.agent) {
          finishAgent(row.agent, e.message, e.durationMs)
          return
        }
      }
      streamIndex = messages.push(e.message) - 1
      if (e.message.role === 'tool' && e.message.toolId) activeTools.set(e.message.toolId, streamIndex)
    }
    if (e.kind === 'progress') {
      const row = messages[activeTools.get(e.id) ?? -1]
      if (row?.role === 'tool') row.progress = ((row.progress ?? '') + e.text).slice(-32768)
    }
    if (e.kind === 'compaction') {
      const { phase, text } = e
      if (phase === 'completed') usage.compactedAt = new Date().toISOString()
      const label =
        phase === 'completed'
          ? 'Context compacted'
          : phase === 'started'
            ? 'Compacting context'
            : 'Context'
      const row: Message = { role: 'notice', label, text }
      if (compactionRow >= 0) messages[compactionRow] = row
      else compactionRow = messages.push(row) - 1
      if (phase !== 'started') compactionRow = -1
    }
    if (e.kind === 'delta') {
      // An editor or terminal error may have been appended during this answer.
      const last = messages[streamIndex]
      if (last?.role === 'assistant' || last?.role === 'reasoning') last.text += e.text
    }
    if (e.kind === 'ask' || e.kind === 'question') reviews.push(e)
    if (e.kind === 'usage') recordUsage(usage, e.metrics)
  }
  onMount(() => {
    api('preferences', undefined)
      .then((p) => {
        prefs = p
        return refreshHistory()
      })
      .catch(fail)
    return window.desktop.listen(receive)
  })
  function newTask() {
    if (!busy && !loading) resetTask()
  }
  function resetTask() {
    editing = undefined
    inspection = undefined
    notes = blankNotes()
    notebook = outputs = undefined
    session = undefined
    messages = []
    text = ''
    usage = { totals: {} }
    query = ''
    composer.focus()
  }
  function closeFile() {
    if (dirty && !confirm('Discard unsaved changes?')) return false
    path = ''
    dirty = false
    return true
  }
  async function chooseWorkspace() {
    if (busy || loading || (dirty && !confirm('Discard unsaved changes if you switch folders?')))
      return false
    loading = true
    try {
      const next = await api('choose', undefined)
      if (!next) return false
      path = ''
      dirty = false
      const draft = editing?.draft ?? text
      terminal = undefined
      terminalVisible = false
      prefs.folder = next
      tasks = []
      const draftNotes = session ? blankNotes() : notes
      resetTask()
      notes = draftNotes
      text = draft
      void refreshHistory()
      return true
    } catch (e) {
      fail(e)
      return false
    } finally {
      loading = false
    }
  }
  async function browse() {
    if (!prefs.folder && !(await chooseWorkspace())) return
    if (files) void browser?.navigate()
    files = true
    rail = true
  }
  function openFile(file: string) {
    if (loading || path === file || !closeFile()) return
    inspection = undefined
    editor ??= import('./Editor.svelte')
    path = file
  }
  async function resume(task: Task) {
    if (busy || loading) return
    loading = true
    try {
      const [result, saved] = await Promise.all([
        api('messages', task.id),
        api('notes', { session: task.id }),
      ])
      resetTask()
      notes = saved
      messages = result.rows
      usage = result.usage
      session = task.id
    } catch (e) {
      fail(e)
    } finally {
      loading = false
    }
  }
  async function remove(task: Task) {
    if (busy || loading || !confirm('Delete this conversation, notes and output, and stop its jobs?'))
      return
    loading = true
    try {
      await api('remove', task.id)
      if (task.id === session) resetTask()
      await refreshHistory()
    } catch (e) {
      fail(e)
    } finally {
      loading = false
    }
  }
  function attach(value: string) {
    if (!value) return
    text += (text ? '\n' : '') + value + '\n'
    tick().then(() => composer.focusEnd())
  }
  function stop() {
    stopping = true
    api('abort', undefined).catch((error) => {
      stopping = false
      fail(error)
    })
  }
  function editMessage(index: number) {
    const row = messages[index]
    if (busy || loading || row?.role !== 'user' || row.sourceIndex === undefined) return
    editing = { index, draft: editing?.draft ?? text }
    text = row.text
    tick().then(() => composer.focusEnd())
  }
  function cancelEdit() {
    if (!editing || busy) return
    text = editing.draft
    editing = undefined
    tick().then(() => composer.focusEnd())
  }
  // A local error (e.g. model discovery while correcting credentials) must
  // not hide the latest failed request. A new conversation turn supersedes it.
  const retryIndex = $derived(messages.findLastIndex((row) => row.role !== 'error' || !!row.retry))
  function retryLast() {
    const last = messages[retryIndex]
    if (last?.role !== 'error' || !last.retry || editing) return
    if (last.retry === 'continue') return send('continue')
    const original = messages.findLast((row) => row.role === 'user')
    if (original) return send(original.text)
  }
  async function send(retryPrompt?: string) {
    if (busy || loading) return
    if (!profile) {
      settings = true
      return
    }
    const input = retryPrompt ?? text.trim()
    if (!input) {
      composer.focus()
      return
    }
    if (!prefs.folder && !(await chooseWorkspace())) return
    if (containsCredential(input)) {
      fail(credentialWarning, 'Message withheld')
      return
    }
    const target = editing && messages[editing.index]
    const edit =
      target?.role === 'user' && target.sourceIndex !== undefined
        ? { sourceIndex: target.sourceIndex, before: target.text }
        : undefined
    if (editing && !edit) return
    if (edit) inspection = undefined
    const last = messages[retryIndex]
    const resending = !editing && last?.role === 'error' && last.retry === 'resend'
    if (resending) {
      const original = messages.findLastIndex((row) => row.role === 'user')
      if (original >= 0 && messages[original]?.text === input) {
        messages.splice(retryIndex, 1)
        messages.splice(original, 1)
      }
    }
    if (editing) text = editing.draft
    else if (!retryPrompt || (resending && text === input)) text = ''
    sentIndex = messages.push({ role: 'user', text: input }) - 1
    stopping = false
    turnStarted = false
    busy = true
    try {
      await api('turn', {
        prompt: input,
        mode,
        sessionId: session,
        edit,
        draftNotes: session ? undefined : $state.snapshot(notes),
      })
      await browser?.refresh()
    } catch (e) {
      if (editing && !turnStarted) fail(e, 'Could not edit message')
      else turnFailed(e)
      if (!turnStarted && !editing && !text) text = input
    } finally {
      if (editing && !turnStarted) {
        messages.splice(sentIndex, 1)
        editing.draft = text
        text = input
      }
      endRetry()
      for (const index of activeTools.values()) {
        const row = messages[index]
        if (row?.agent) finishAgent(row.agent)
        else if (row?.role === 'tool' && row.progress) {
          messages.push(
            row.label === 'sleep'
              ? { role: 'notice', label: 'Wait cancelled', text: 'The timer stopped.' }
              : {
                  role: 'result',
                  label: 'Interrupted output',
                  text: row.progress,
                },
          )
          row.progress = undefined
        }
      }
      activeTools.clear()
      if (compactionRow >= 0) {
        messages[compactionRow] = { role: 'notice', label: 'Context', text: 'Compaction interrupted' }
        compactionRow = -1
      }
      streamIndex = -1
      busy = false
      reviews = []
      await refreshHistory()
      // Don't move focus away from a selection, editor, or terminal when a turn ends.
      if (document.activeElement === document.body && document.getSelection()?.isCollapsed)
        composer.focus()
    }
  }
  async function respond(value: boolean | string) {
    const item = reviews.shift()
    if (!item) return
    try {
      if (item.kind === 'question')
        await api('answer', {
          id: item.id,
          answer: containsCredential(String(value)) ? credentialWarning : String(value),
        })
      else await api('approve', { id: item.id, approved: value === true })
    } catch (e) {
      fail(e)
    }
  }
  function openCustomize() {
    customization = import('./Customize.svelte')
  }
  function shortcut(e: KeyboardEvent) {
    if (settings || customization || notebook !== undefined || outputs !== undefined) return
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'n') {
        e.preventDefault()
        newTask()
      }
      if (e.key === 'k') {
        e.preventDefault()
        rail = true
        files = false
        tick().then(() => historyPanel?.focusSearch())
      }
      if (e.key === '.' && !busy && !loading) {
        e.preventDefault()
        openCustomize()
      }
      if (e.key === ',' && !busy) {
        e.preventDefault()
        settings = true
      }
    }
    if (e.key === 'Escape' && inspection) {
      inspection = undefined
      return
    }
    if (e.key === 'Escape' && editing && !busy) cancelEdit()
    if (e.key === 'Escape' && busy && !document.querySelector(':popover-open')) stop()
  }
</script>

<svelte:window
  bind:innerWidth={width}
  bind:innerHeight={height}
  onkeydown={shortcut}
  onbeforeunload={(e) => {
    if (dirty) {
      e.preventDefault()
      e.returnValue = false
    }
  }}
/>
<div class="app" class:split={path} data-theme={light ? 'light' : 'dark'}>
  {#if rail}
    <ResizablePane
      name="sidebar"
      edge="right"
      min={200}
      max={Math.min(Math.floor(width * 0.45), width - minChat - (path ? minEditor : 0))}
      initial={width <= 1050 ? 210 : 248}
    >
      <aside>
        <div class="brand">
          <span class="mark" aria-hidden="true">&gt;_</span>ClineGUI<small>v{version}</small>
        </div>
        <button class="new" disabled={busy || loading} onclick={newTask}>
          <Plus /> New task <kbd>Ctrl N</kbd>
        </button>
        <button
          class="nav"
          disabled={busy || loading}
          onclick={chooseWorkspace}
          title={prefs.folder || 'Open folder'}
        >
          <FolderOpen /><span class="truncate">
            {prefs.folder ? nameOf(prefs.folder) : 'Open folder'}
          </span><ChevronDown />
        </button>
        <div class="tabs">
          <button aria-pressed={!files} class:active={!files} onclick={() => (files = false)}>
            <History />History
          </button><button aria-pressed={files} class:active={files} onclick={() => browse()}>
            <Files />Files
          </button>
        </div>
        {#if files}
          {#key prefs.folder}<FileBrowser
              bind:this={browser}
              workspace={prefs.folder}
              {path}
              open={openFile}
            />{/key}
        {:else}
          <TaskHistory
            bind:this={historyPanel}
            bind:query
            {tasks}
            {session}
            disabled={busy || loading}
            {resume}
            {remove}
          />
        {/if}
        <nav class="bottom" aria-label="Preferences">
          <button
            class="nav"
            disabled={busy || loading}
            onclick={openCustomize}
            aria-keyshortcuts="Control+."
          >
            <Blocks />Customize<kbd aria-hidden="true">Ctrl .</kbd>
          </button>
          <button
            class="nav"
            onclick={() => (settings = true)}
            disabled={busy}
            aria-keyshortcuts="Control+,"
          >
            <Settings2 />Settings<kbd aria-hidden="true">Ctrl ,</kbd>
          </button>
        </nav>
      </aside>
    </ResizablePane>
  {/if}
  <main class:withTerminal={terminalVisible}>
    <header>
      <button class="icon" title="Toggle sidebar" onclick={() => (rail = !rail)}><PanelLeft /></button>
      <span class="divider"></span>
      <button class="crumb" disabled={busy || loading} onclick={chooseWorkspace}>
        <FolderOpen /><span class="truncate">{prefs.folder ? nameOf(prefs.folder) : 'Workspace'}</span>
      </button>
      <ChevronRight /><span class="truncate" {title}>{title}</span>
      <div class="grow"></div>
      <button
        class="icon"
        title="Task memory"
        class:chosen={!!notes.instructions || !!notes.markdown || !!notes.variables.length}
        disabled={loading || (busy && !session)}
        onclick={() => pin('')}
      >
        <NotebookPen />
      </button>
      <button
        class="icon"
        title="Jobs and output"
        aria-label="Jobs and output"
        class:chosen={count > 0}
        disabled={!session || loading}
        onclick={() => (outputs = '')}
      >
        <Activity />{#if count > 0}<span aria-live="polite">{count} running</span>{/if}
      </button>
      <button
        class="icon"
        class:active={terminalVisible}
        title="Toggle terminal"
        aria-pressed={terminalVisible}
        disabled={loading}
        onclick={toggleTerminal}
      >
        <Shell />
      </button>
      <button class="icon" title="New task" disabled={busy || loading} onclick={newTask}>
        <Plus />
      </button>
    </header>
    <div class="body" bind:clientWidth={bodyWidth}>
      <div class="chat" class:empty={!messages.length}>
        {#if messages.length}
          {#key messages[0]}<Thread
              bind:this={thread}
              selected={inspection === 'notebook' ? undefined : inspection}
              inspect={(run) => (inspection = inspection === run ? undefined : run)}
              {pin}
              openOutput={(id) => (outputs = id)}
              {editMessage}
              {retryLast}
              {retryIndex}
              {loading}
              editing={editing?.index}
              retrying={!!retry}
              {messages}
              {streamIndex}
              {busy}
              review={reviews[0]}
              {respond}
            />{/key}
        {:else}
          <Welcome folder={prefs.folder} connected={!!profile} />
        {/if}
        <div class="column composer">
          <Composer
            bind:this={composer}
            editing={!!editing && !busy}
            {cancelEdit}
            bind:text
            bind:mode
            {profile}
            folder={prefs.folder}
            {openCustomize}
            {busy}
            {loading}
            empty={!messages.length}
            {send}
            {stop}
            openSettings={() => (settings = true)}
          />
        </div>
      </div>
      {#if inspection}
        {#snippet inspector(run: AgentRun | 'notebook')}
          {#key run}<TaskInspector
              run={run === 'notebook' ? undefined : run}
              {pin}
              {notes}
              close={() => (inspection = undefined)}
              openOutput={(id) => (outputs = id)}
            />{/key}
        {/snippet}
        {#if bodyWidth >= minChat + 320}
          <ResizablePane
            name="agent inspector"
            edge="left"
            min={320}
            max={bodyWidth - minChat}
            initial={Math.min(430, bodyWidth * 0.39)}
          >
            {@render inspector(inspection)}
          </ResizablePane>
        {:else}
          <div class="agent-drawer">{@render inspector(inspection)}</div>
        {/if}
      {/if}
      {#if path && editor}
        {#await editor then component}
          <ResizablePane
            name="editor"
            hidden={!!inspection}
            edge="left"
            min={minEditor}
            max={bodyWidth - minChat}
            initial={bodyWidth * 0.52}
          >
            {#key path}<component.default {light} {path} {attach} bind:dirty close={closeFile} />{/key}
          </ResizablePane>
        {/await}
      {/if}
    </div>
    {#if terminal}
      <ResizablePane
        name="terminal"
        edge="top"
        min={120}
        max={height - minWorkspaceHeight}
        initial={Math.max(155, Math.min(height * 0.28, 360))}
        hidden={!terminalVisible}
      >
        {#await terminal then component}
          <component.default
            {light}
            {attach}
            close={() => {
              terminalVisible = false
              terminal = undefined
            }}
          />
        {/await}
      </ResizablePane>
    {/if}
    <div class="status">
      <button disabled={busy} onclick={() => (settings = true)}>
        <i class:ready={profile}></i><span class="truncate">
          {profile?.name || 'No model configured'}
        </span>{#if !profile}<ArrowUpRight />{/if}
      </button>
      <div class="grow"></div>
      <ContextUsage {usage} options={profile?.advanced} /><span class="divider"></span>
      <button disabled={busy} onclick={() => (settings = true)}>
        <ShieldCheck />{prefs.approval === 'ask'
          ? 'Ask every time'
          : prefs.approval === 'read'
            ? 'Auto-approve reads and waits'
            : 'YOLO'}
      </button>
    </div>
  </main>
  {#if notebook !== undefined}
    <TaskMemory
      {session}
      {notes}
      pin={notebook}
      dock={() => (inspection = 'notebook')}
      saved={(value) => (notes = value)}
      close={() => (notebook = undefined)}
    />
  {/if}
  {#if outputs !== undefined && session}
    <TaskOutput {session} selected={outputs} {pin} close={() => (outputs = undefined)} />
  {/if}
  {#if customization}
    {#await customization then component}
      <component.default
        {prefs}
        saved={(p) => (prefs = p)}
        close={() => (customization = undefined)}
        insert={(command) => {
          customization = undefined
          text = command + ' ' + text.replace(/^\/(?:skill|workflow)?\s*$/, '')
          tick().then(() => composer.focusEnd())
        }}
      />
    {/await}
  {/if}
  {#if settings}<Settings
      {prefs}
      close={() => (settings = false)}
      saved={(p) => {
        prefs = p
        settings = false
        composer.focus()
      }}
    />{/if}
</div>
