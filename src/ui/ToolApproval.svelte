<script lang="ts">
  import { ShieldCheck } from '@lucide/svelte'
  let {
    input,
    name,
    approve,
    source,
  }: { source?: string; input: string; name: string; approve: (approved: boolean) => void } = $props()
  function editorChange(input: string) {
    try {
      const value = JSON.parse(input)
      if (typeof value?.path === 'string' && typeof value.new_text === 'string') return value
    } catch {
      // Unknown tool formats still need to be reviewable verbatim.
    }
    return null
  }
  let change = $derived(name === 'editor' ? editorChange(input) : null)
</script>

<div class="review">
  <div class="row"><ShieldCheck />Review · {name}</div>
  {#if source}<small>Subagent · {source}</small>{/if}
  {#if change}
    <div class="changes">
      <b>{change.path}</b>{#if change.insert_line}
        · Insert at line {change.insert_line}{/if}
      {#if change.old_text}<div class="remove">− {change.old_text}</div>{/if}
      <div class="add">+ {change.new_text}</div>
    </div>
  {:else}
    <pre>{input}</pre>
  {/if}
  <footer>
    <button onclick={() => approve(false)}>Reject</button>
    <button class="primary" onclick={() => approve(true)}>Approve</button>
  </footer>
</div>
