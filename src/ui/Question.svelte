<script lang="ts">
  import { MessageCircleQuestion, ArrowUp } from '@lucide/svelte'
  import type { Question } from '../shared/api'
  let { item, answer }: { item: Question; answer: (value: string) => void } = $props()
  let custom = $state('')
</script>

<div class="review question">
  <div class="row"><MessageCircleQuestion />Cline needs your input</div>
  <div class="choices">
    <strong>{item.question}</strong>
    {#each item.options as option}
      <button onclick={() => answer(option)}>{option}</button>
    {/each}
  </div>
  <form
    class="row"
    onsubmit={(e) => {
      e.preventDefault()
      if (custom.trim()) answer(custom.trim())
    }}
  >
    <input aria-label="Custom answer" placeholder="Or write your answer…" bind:value={custom} />
    <button class="primary" aria-label="Submit answer" disabled={!custom.trim()}><ArrowUp /></button>
  </form>
</div>

<style>
  .question {
    gap: 10px;
    max-height: min(48vh, 400px);
  }
  .question > .row > :global(svg) {
    color: var(--accent);
  }
  .choices {
    overflow: auto;
    overscroll-behavior: contain;
    display: grid;
    gap: 6px;
    overflow-wrap: anywhere;
  }
  strong {
    font-size: 14px;
    font-weight: 550;
    margin-bottom: 4px;
    white-space: pre-wrap;
  }
  .choices button {
    white-space: normal;
    text-align: left;
    justify-content: start;
    color: var(--ink);
    border: 1px solid var(--edge);
  }
  .choices button:hover {
    border-color: var(--accent);
    background: var(--tint);
  }
  form {
    padding: 4px 5px 4px 12px;
    border: 1px solid var(--edge);
    background: var(--bg);
    border-radius: var(--radius);
  }
  form:focus-within {
    border-color: var(--accent);
  }
  input {
    flex: 1;
  }
</style>
