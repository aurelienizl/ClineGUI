<script lang="ts">
  import {
    Network,
    NotebookPen,
    X,
    Square,
    Pin,
    Activity,
    ChevronRight,
    Check,
    Clock3,
  } from '@lucide/svelte'
  import { render } from './markdown'
  import type { AgentRun } from '../shared/agents'
  import type { Notes } from '../shared/task'
  import { api, getErrorReporter } from './utils'
  let {
    run,
    close,
    pin,
    notes,
    openOutput,
  }: {
    run?: AgentRun
    close: () => void
    pin: (text: string) => void
    notes: Notes
    openOutput: (id: string) => void
  } = $props()
  let memory = $state(false)
  const report = getErrorReporter()
  let now = $state(Date.now())
  const elapsed = $derived(
    run?.durationMs ?? (run?.started ? Math.max(0, now - run.started) : undefined),
  )
  const savedId = $derived(run?.report?.match(/\[Output ([a-f0-9]{32})\]/)?.[1])
  $effect(() => {
    if (!run?.token) return
    const interval = setInterval(() => (now = Date.now()), 1000)
    return () => clearInterval(interval)
  })
  async function cancel() {
    if (!run) return
    const target = run
    const { token, status } = target
    if (!token) return
    target.status = 'Stopping'
    try {
      await api('stopAgent', token)
    } catch (e) {
      if (target.token === token) target.status = status
      report(e, 'Stop agent')
    }
  }
</script>

<section class="inspector" aria-label={run ? 'Agent inspector' : 'Notebook inspector'}>
  <nav class="row">
    {#if run}<button aria-pressed={!memory} onclick={() => (memory = false)}>
        <Network />Activity
      </button>{/if}
    <button aria-pressed={memory || !run} onclick={() => (memory = true)}>
      <NotebookPen />Notebook
    </button>
    <div class="grow"></div>
    <button
      class="icon"
      aria-label={run ? 'Close agent inspector' : 'Close notebook inspector'}
      onclick={close}
    >
      <X />
    </button>
  </nav>
  <div class="scroll">
    {#if memory || !run}
      <h2>Task notebook</h2>
      <small>Shared with agents · Revision {notes.revision}</small>
      <button class="outline" onclick={() => pin('')}><NotebookPen />Edit notebook</button>
      {#if notes.markdown}<div class="markdown">{@html render(notes.markdown)}</div>{:else}<p>
          No findings saved yet.
        </p>{/if}
    {:else}
      <div class="row meta">
        <b class:waiting={run.status === 'Needs approval'} class:failed={run.status === 'Failed'}>
          {run.status}
        </b>
        {#if elapsed !== undefined}<Clock3 />{elapsed < 1000
            ? elapsed + ' ms'
            : (elapsed / 1000).toFixed(1) + ' s'}{/if}
        <div class="grow"></div>
        {#if run.token}<button
            class="outline stop"
            disabled={run.status === 'Stopping'}
            onclick={cancel}
          >
            <Square />Stop agent
          </button>{/if}
      </div>
      <h2>{run.task}</h2>
      {#if run.instructions}<p class="instructions">{run.instructions}</p>{/if}
      {#if run.retry}<p role="status">{run.retry}</p>{/if}
      {#if run.steps.length}
        <h3><Activity />Tool activity</h3>
        {#each run.steps as step}
          <details>
            <summary>
              <ChevronRight /><b class="truncate">{step.name}</b><span class="grow"></span>
              {#if step.failed}<span class="failed">Failed</span>
              {:else if step.output !== undefined}<Check />{:else if run.token}Running{:else}Stopped{/if}
            </summary>
            <pre>{step.input}</pre>
            {#if step.output}<pre>{step.output}</pre>{/if}
          </details>
        {/each}
      {/if}
      {#if run.report}
        <h3>{run.summary}</h3>
        <div class="markdown">{@html render(run.report)}</div>
        {#if savedId}<button onclick={() => openOutput(savedId!)}>View saved output</button>{/if}
        <button class="outline" onclick={() => pin(run.task + '\n\n' + run.report!)}>
          <Pin />Pin to notebook
        </button>
      {/if}
    {/if}
  </div>
</section>

<style>
  .inspector {
    height: 100%;
    border-left: 1px solid var(--edge);
    background: var(--sidebar);
    display: flex;
    flex-direction: column;
  }
  nav {
    border-bottom: 1px solid var(--line);
    padding: 10px 12px;
    gap: 4px;
  }
  nav button[aria-pressed='true'] {
    color: var(--ink);
    background: var(--hover);
  }
  .scroll {
    padding: 18px;
    overflow: auto;
    overflow-wrap: anywhere;
    scrollbar-gutter: stable;
  }
  .meta {
    font-size: 12px;
    color: var(--sub);
  }
  .meta b,
  summary :global(svg:last-child) {
    color: var(--accent);
  }
  h2 {
    font-size: 17px;
    font-weight: 600;
    margin: 12px 0 6px;
  }
  h3 {
    margin: 21px 0 10px;
    font-size: 13px;
    font-weight: 600;
  }
  p {
    white-space: pre-wrap;
    line-height: 1.65;
  }
  .markdown {
    font-size: 13px;
    user-select: text;
  }
  .instructions,
  small {
    color: var(--sub);
  }
  small {
    margin-bottom: 14px;
  }
  .meta b.waiting {
    color: var(--amber);
  }
  .stop,
  .failed,
  .meta b.failed {
    color: var(--error);
  }
  details {
    background: var(--surface);
  }
  pre {
    padding: 9px;
    font-size: 12px;
    margin: 6px 0;
    background: var(--bg);
    border-radius: var(--radius);
  }
</style>
