<script lang="ts">
  import { Gauge } from '@lucide/svelte'
  import type { Usage } from '../shared/api'
  import type { Advanced } from '../shared/advanced'
  let { usage, options }: { usage: Usage; options?: Advanced } = $props()
  const tokens = $derived(usage.latest?.inputTokens)
  const limit = $derived(options?.contextWindow)
  const percent = $derived(tokens && limit ? Math.round((tokens / limit) * 100) : undefined)
  const fields = [
    ['inputTokens', 'Input'],
    ['outputTokens', 'Output'],
    ['reasoningTokenCount', 'Reasoning'],
    ['cacheReadTokens', 'Cache read'],
    ['cacheWriteTokens', 'Cache write'],
  ] as const
  const format = (n?: number) => n?.toLocaleString() ?? '—'
</script>

<button popovertarget="context-usage" aria-label="Context usage" title="Context usage and compaction">
  <Gauge />
  {#if percent !== undefined}Context {percent}%{:else if tokens}{format(tokens)} input{:else}Context{/if}
</button>
<div popover="auto" id="context-usage">
  <strong>Context window</strong>
  <div class="row">
    <span>{tokens ? format(tokens) + ' input tokens' : 'Waiting for usage data'}</span>
    <div class="grow"></div>
    {#if limit}<b>{format(limit)} limit</b>{/if}
  </div>
  {#if limit && tokens}<progress max={limit} value={tokens}></progress>{/if}
  <small>
    {limit
      ? 'Latest reported prompt size. Cline reserves space for output.'
      : 'Set a context window in advanced settings to see a percentage.'}
  </small>
  <table>
    <thead><tr><th>Tokens</th><th>Latest call</th><th>Task</th></tr></thead>
    <tbody>
      {#each fields as [key, label]}
        <tr>
          <td>{label}</td><td>{format(usage.latest?.[key])}</td><td>{format(usage.totals[key])}</td>
        </tr>
      {/each}
      {#if usage.totals.cost != null && usage.totals.cost > 0}
        <tr>
          <td>Cost (USD)</td><td>{usage.latest?.cost?.toFixed(4) ?? '—'}</td><td>
            {usage.totals.cost.toFixed(4)}
          </td>
        </tr>
      {/if}
    </tbody>
  </table>
  <small>Subagent usage is reported separately in chat.</small>
  <strong>Compaction</strong> · {options?.compaction ?? 'SDK default'}
  <small>
    {usage.compactedAt
      ? 'Last compacted ' + new Date(usage.compactedAt).toLocaleString()
      : 'No saved compaction for this task.'}
  </small>
</div>

<style>
  #context-usage {
    position: fixed;
    inset: auto 16px 40px auto;
    margin: 0;
    width: 320px;
    max-height: 80vh;
    padding: 18px;
    border: 1px solid var(--edge);
    background: var(--surface);
    color: var(--ink);
    box-shadow: 0 12px 40px #0003;
    border-radius: var(--radius);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  strong {
    font-size: 13px;
    font-weight: 600;
  }
  .row {
    margin-top: 8px;
    color: var(--sub);
  }
  progress {
    accent-color: var(--ink);
    width: 100%;
    height: 4px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 15px 0;
  }
  td,
  th {
    padding: 5px 0;
    text-align: right;
    border: none;
    border-bottom: 1px solid var(--line);
  }
  th,
  td:first-child {
    color: var(--sub);
    font-weight: 450;
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
</style>
