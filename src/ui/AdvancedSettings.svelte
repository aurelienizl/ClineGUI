<script lang="ts">
  import { ChevronRight } from '@lucide/svelte'
  import { efforts, type Advanced } from '../shared/advanced'
  let { options = $bindable() }: { options: Advanced } = $props()
</script>

<details class="advanced">
  <summary><ChevronRight />Advanced model settings</summary>
  <small>Shared by Act and Plan. Blank fields use model defaults.</small>
  <div class="pair">
    <label>
      Temperature<input
        type="number"
        step="any"
        min="0"
        max="2"
        placeholder="Auto"
        bind:value={options.temperature}
      />
    </label>
    <label>
      Request timeout (seconds)<input
        type="number"
        min="1"
        max="2147483"
        placeholder="Auto"
        bind:value={options.timeoutSeconds}
      />
    </label>
  </div>
  <div class="pair">
    <label>
      Context window (tokens)<input
        type="number"
        min="1"
        placeholder="Auto"
        bind:value={options.contextWindow}
      />
    </label>
    <label>
      Max output tokens<input
        type="number"
        min="1"
        placeholder="Auto"
        bind:value={options.maxTokensPerTurn}
      />
    </label>
  </div>
  <div class="pair">
    <label>
      Thinking<select bind:value={options.thinking}>
        <option value={undefined}>Auto</option><option value="on">On</option><option value="off">
          Off
        </option>
      </select>
    </label>
    <label>
      Reasoning effort<select disabled={options.thinking === 'off'} bind:value={options.reasoningEffort}>
        <option value={undefined}>Auto</option>{#each efforts as level}<option value={level}>
            {level}
          </option>{/each}
      </select>
    </label>
  </div>
  <div class="pair">
    <label>
      Thinking budget (tokens)<input
        type="number"
        min="1"
        disabled={options.thinking === 'off'}
        placeholder="Auto"
        bind:value={options.thinkingBudgetTokens}
      />
    </label>
    <label>
      Tool calling<select bind:value={options.textOnly}>
        <option value={false}>Enabled</option><option value={true}>Text only</option>
      </select>
    </label>
  </div>
  <label>
    Image input<select bind:value={options.imageInput} disabled={options.textOnly}>
      <option value={true}>Enabled</option><option value={false}>Disabled</option>
    </select>
  </label>
  <small>
    Disable image input for models without vision. Thinking controls depend on model and server support.
  </small>
  <div class="pair">
    <label>
      Max agent iterations<input
        type="number"
        min="1"
        placeholder="Auto"
        bind:value={options.maxIterations}
      />
    </label>
    <label>
      Max consecutive mistakes<input
        type="number"
        min="1"
        placeholder="Auto"
        bind:value={options.maxConsecutiveMistakes}
      />
    </label>
  </div>
  <label>
    Context compaction<select bind:value={options.compaction}>
      <option value={undefined}>SDK default</option>
      <option value="basic">Basic · trim older context</option>
      <option value="agentic">Agentic · summarize with a model</option>
      <option value="off">Off</option>
    </select>
  </label>
  {#if options.compaction === 'agentic'}
    <label>
      Recent tokens to preserve<input
        type="number"
        min="1"
        placeholder="Auto"
        bind:value={options.preserveRecentTokens}
      />
    </label>
    <label>
      Summary model ID<input
        list="model-list"
        placeholder="Same as active model"
        bind:value={options.summaryModel}
      />
    </label>
    {#if options.summaryModel?.trim()}
      <label>
        Summary context window (tokens)<input
          type="number"
          min="1"
          placeholder={options.contextWindow?.toString() ?? 'Model default'}
          bind:value={options.summaryWindow}
        />
      </label>
    {/if}
    <small>Summaries use this connection and may incur extra requests.</small>
  {/if}
  <button type="button" class="reset" onclick={() => (options = { textOnly: false, imageInput: true })}>
    Reset advanced settings
  </button>
</details>

<style>
  .advanced {
    margin-top: 16px;
    padding: 12px;
  }
  summary {
    font-weight: 550;
  }
  .reset {
    margin: 12px auto 0 0;
    font-size: 12px;
  }
</style>
