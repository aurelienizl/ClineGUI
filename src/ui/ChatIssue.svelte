<script lang="ts">
  import {
    ChevronRight,
    CircleAlert,
    LoaderCircle,
    CircleCheck,
    CircleStop,
    RotateCw,
  } from '@lucide/svelte'
  import type { ChatError } from '../shared/api'
  let { issue, retry }: { issue: ChatError; retry?: () => void } = $props()
  const message = $derived(issue.text.trim())
  const summary = $derived(message.split('\n')[0]?.slice(0, 240) ?? '')
  const compact = $derived(issue.state === 'recovered' || issue.state === 'stopped')
</script>

<div class="issue" data-state={issue.state} class:compact aria-live="polite">
  <div class="row">
    {#if issue.state === 'retrying'}<LoaderCircle class="retry-icon" />
    {:else if issue.state === 'recovered'}<CircleCheck />
    {:else if issue.state === 'stopped'}<CircleStop />
    {:else}<CircleAlert />{/if}
    <b>{issue.label}</b>
    {#if compact}<span class="truncate">{summary}</span>{/if}
    {#if retry}
      <button
        class="outline"
        onclick={retry}
        title={issue.retry === 'continue'
          ? 'Resume from the last saved step'
          : 'Send the original prompt again'}
      >
        <RotateCw />Retry
      </button>
    {/if}
  </div>
  {#if !compact}
    <p>{summary}</p>
    {#if message.length > summary.length}
      <details>
        <summary><ChevronRight />Details</summary>
        <pre>{message.slice(summary.length).trim()}</pre>
      </details>
    {/if}
  {/if}
</div>

<style>
  .issue {
    --tone: var(--error);
    background: color-mix(in srgb, var(--tone) 6%, var(--surface));
    border-left: 3px solid var(--tone);
    border-radius: 4px;
    padding: 12px 14px;
    margin: 12px 0;
    overflow-wrap: anywhere;
    font-size: 13px;
  }
  .row {
    color: var(--tone);
    min-width: 0;
  }
  .row :global(svg) {
    flex-shrink: 0;
  }
  button {
    margin-left: auto;
    color: var(--ink);
    padding: 4px 10px;
  }
  p {
    margin: 5px 0 0 24px;
    color: var(--ink);
    user-select: text;
  }
  details {
    margin: 6px 0 0 24px;
    padding: 0;
    border: 0;
    background: transparent;
  }
  details pre {
    margin-bottom: 0;
  }
  .issue[data-state='retrying'] {
    --tone: var(--amber);
  }
  .issue[data-state='recovered'] {
    --tone: var(--accent);
  }
  .issue[data-state='stopped'] {
    --tone: var(--sub);
  }
  .compact {
    padding: 6px 0;
    border: none;
    background: transparent;
    font-size: 12px;
  }
  .compact b {
    white-space: nowrap;
  }
  span {
    color: var(--dim);
  }
  @media (prefers-reduced-motion: no-preference) {
    .issue :global(.retry-icon) {
      animation: spin 1s linear infinite;
    }
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
