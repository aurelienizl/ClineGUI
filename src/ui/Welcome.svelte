<script lang="ts">
  let { connected, folder }: { connected: boolean; folder: string } = $props()
</script>

<div class="intro column">
  <div class="section-label">Workspace // New task</div>
  <h1>What are we working on?</h1>
  {#if !connected || !folder}
    <p>
      {!connected
        ? 'Set up a model to start your first conversation.'
        : 'Open a folder to give Cline a workspace.'}
    </p>
  {/if}
</div>

<style>
  .intro {
    margin-bottom: 22px;
  }
  h1 {
    font-size: clamp(22px, 4cqi, 30px);
    color: var(--strong);
    letter-spacing: -0.025em;
    margin: 8px 0 0;
    line-height: 1.3;
  }
  p {
    margin: 8px 0 0;
    color: var(--dim);
  }
</style>
