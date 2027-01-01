<script lang="ts">
  import { FileCode2, FileText, Folder, Image } from '@lucide/svelte'
  import { previewType, type Citation } from '../shared/citation'

  let { label, citation, open }: { label: string; citation: Citation; open: () => void } = $props()
  const path = $derived(citation.path)
  const mime = $derived(previewType(path))
  const lines = $derived(citation.range)
  const title = $derived(
    path + (lines ? '#L' + lines.start + (lines.end !== lines.start ? '-L' + lines.end : '') : ''),
  )
</script>

<button type="button" class="file-link" {title} onclick={open}>
  {#if path.endsWith('/')}<Folder />
  {:else if mime?.startsWith('image/')}<Image />
  {:else if mime || /\.(md|txt)$/i.test(path)}<FileText />
  {:else}<FileCode2 />{/if}{label || title}
</button>

<style>
  button.file-link {
    display: inline;
    padding: 0;
    color: var(--blue);
    font: inherit;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
    text-decoration: underline;
    text-underline-offset: 3px;
    user-select: text;
  }
  button :global(svg) {
    vertical-align: -2px;
    width: 1em;
    height: 1em;
    margin-right: 4px;
  }
</style>
