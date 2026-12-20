<script lang="ts">
  import {
    Network,
    CircleCheck,
    CircleStop,
    CircleAlert,
    ShieldCheck,
    ChevronRight,
    LoaderCircle,
  } from '@lucide/svelte'
  import type { AgentRun } from '../shared/agents'
  let {
    runs,
    selected,
    inspect,
  }: { runs: AgentRun[]; selected?: AgentRun; inspect: (run: AgentRun) => void } = $props()
  const finished = $derived(runs.filter((r) => r.report !== undefined || r.status === 'Stopped').length)
  const pending = $derived(runs.some((r) => r.status === 'Needs approval'))
</script>

<div class="agents" role="group" aria-label="Agent activity">
  <div class="row heading">
    <Network />Agent activity<span class="grow"></span>
    <small class:waiting={pending}>
      {pending ? 'Approval needed' : finished + ' of ' + runs.length + ' finished'}
    </small>
  </div>
  {#each runs as run}
    {@const last = run.steps.at(-1)}
    <button
      class="agent"
      aria-pressed={selected === run}
      onclick={() => inspect(run)}
      data-state={run.status}
    >
      {#if run.status === 'Complete'}<CircleCheck />{:else if run.status === 'Failed'}<CircleAlert
        />{:else if run.status === 'Stopped'}<CircleStop
        />{:else if run.status === 'Needs approval'}<ShieldCheck />{:else}<LoaderCircle
          class="retry-icon"
        />{/if}
      <span class="grow truncate">
        <b>{run.task}</b>
        <small class="truncate">
          {run.retry || run.report || last?.name || run.instructions || 'Preparing assignment'}
        </small>
      </span>
      <span class="status-text">{run.status}</span><ChevronRight />
    </button>
  {/each}
</div>

<style>
  .agents {
    border: 1px solid var(--edge);
    background: var(--surface);
    border-radius: var(--radius);
    overflow: hidden;
    margin: 12px 0;
  }
  .heading {
    background: var(--panel);
    margin: 0;
    font: 600 12px var(--mono);
    padding: 12px 16px;
  }
  .heading :global(svg) {
    color: var(--accent);
  }
  small {
    margin: 0;
    font-size: 12px;
    font-weight: 400;
    color: var(--sub);
  }
  .agent {
    --signal: var(--blue);
    width: 100%;
    padding: 12px 14px;
    gap: 12px;
    border-top: 1px solid var(--line);
    border-radius: 0;
    text-align: left;
  }
  .agent[aria-pressed='true'] {
    background: var(--hover);
    box-shadow: inset 3px 0 var(--accent);
  }
  .agent[data-state='Complete'] {
    --signal: var(--accent);
  }
  .agent[data-state='Stopped'] {
    --signal: var(--sub);
  }
  .agent[data-state='Failed'] {
    --signal: var(--error);
  }
  .agent[data-state='Needs approval'] {
    --signal: var(--amber);
  }
  .waiting {
    color: var(--amber);
  }
  .agent :global(svg:first-child),
  .status-text {
    color: var(--signal);
  }
  .status-text {
    font-size: 12px;
  }
  b {
    font-weight: 550;
    color: var(--ink);
  }
  .agent small {
    display: block;
    color: var(--dim);
    margin-top: 3px;
  }
</style>
