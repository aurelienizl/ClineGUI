<script lang="ts">
  import { onMount } from 'svelte'
  import DOMPurify from 'dompurify'
  import { marked } from 'marked'
  import {
    Network,
    NotebookPen,
    Activity,
    ArrowDown,
    Pencil,
    RotateCw,
    ChevronRight,
    Copy,
    Check,
    Terminal,
    CircleAlert,
    LoaderCircle,
    CircleCheck,
    CircleStop,
  } from '@lucide/svelte'
  import { getErrorReporter } from './utils'
  import Mark from './Mark.svelte'
  import Question from './Question.svelte'
  import ToolApproval from './ToolApproval.svelte'
  import type { Message, Interaction } from '../shared/api'
  let {
    pin,
    openOutput,
    editMessage,
    retryLast,
    retryIndex,
    loading,
    editing,
    messages,
    streamIndex,
    retrying,
    busy,
    review,
    respond,
  }: {
    pin: (text: string) => void
    openOutput: (id: string) => void
    editMessage: (index: number) => void
    retryLast: () => void
    retryIndex: number
    loading: boolean
    editing?: number
    messages: Message[]
    streamIndex: number
    retrying: boolean
    busy: boolean
    review?: Interaction
    respond: (value: boolean | string) => void
  } = $props()
  const report = getErrorReporter()
  let thread: HTMLDivElement,
    follow = $state(true),
    selection = $state(false),
    pendingMarkdown = $state<number | undefined>(),
    copied = $state(-1)
  function followOutput(node: HTMLElement, text: string) {
    function update(value: string) {
      const bottom = node.scrollHeight - node.clientHeight - node.scrollTop < 3
      node.textContent = value
      if (bottom) node.scrollTop = node.scrollHeight
    }
    update(text)
    return { update }
  }
  function render(text: string) {
    return DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }), {
      ALLOWED_TAGS: [
        'p',
        'strong',
        'em',
        'ul',
        'ol',
        'li',
        'pre',
        'code',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'hr',
        'br',
        'blockquote',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
        'del',
      ],
      ALLOWED_ATTR: [],
    })
  }
  // The range under the mouse must survive token arrival. Append only the new
  // characters and format the completed answer once selection has ended.
  function stream(node: HTMLElement, text: string) {
    const content = document.createTextNode(text)
    node.append(content)
    return {
      update(next: string) {
        content.appendData(next.slice(content.length))
      },
    }
  }
  let lastTop = 0
  $effect(() => {
    // Removing a review can clamp scrollTop before the tool result arrives
    // in the same frame. Use that new position as the baseline for user scrolls.
    if (!review) lastTop = thread.scrollTop
  })
  export function bottom() {
    follow = true
    thread.scrollTop = thread.scrollHeight
    lastTop = thread.scrollTop
  }
  function track() {
    // A scroll event from bottom() can arrive after the next token has
    // increased scrollHeight. Only upward movement should interrupt follow.
    const top = thread.scrollTop
    if (thread.scrollHeight - top - thread.clientHeight <= 2) follow = true
    else if (top < lastTop) follow = false
    lastTop = top
  }
  onMount(() => {
    function selected() {
      const range = document.getSelection()
      const wasSelected = selection
      selection = !!range && !range.isCollapsed && thread.contains(range.anchorNode)
      if (selection) {
        follow = false
        const stream = thread.querySelector('.stream')
        if (stream && range?.containsNode(stream, true)) pendingMarkdown = streamIndex
      } else if (wasSelected) {
        pendingMarkdown = undefined
        track()
      }
    }
    const observer = new ResizeObserver(() => {
      if (follow && !selection) {
        track()
        if (follow) bottom()
      }
    })
    observer.observe(thread)
    observer.observe(thread.firstElementChild!)
    document.addEventListener('selectionchange', selected)
    bottom()
    return () => {
      observer.disconnect()
      document.removeEventListener('selectionchange', selected)
    }
  })
  async function copy(text: string, i: number) {
    try {
      await navigator.clipboard.writeText(text)
    } catch (error) {
      report(error, 'Clipboard')
      return
    }
    copied = i
    setTimeout(() => (copied = -1), 1400)
  }
</script>

<div class="thread" class:following={busy && follow} bind:this={thread} onscroll={track}>
  <div class="column">
    {#each messages as row, i}
      {#if row.role === 'user'}
        <div class="user" class:editing={editing === i}>
          {row.text}{#if row.sourceIndex !== undefined}
            <button
              class="icon edit-message"
              title="Edit message"
              aria-label="Edit message"
              disabled={busy || loading || editing !== undefined}
              onclick={() => editMessage(i)}
            >
              <Pencil />
            </button>
          {/if}
        </div>
      {:else if row.role === 'question'}
        <p class="question-text">{row.text}</p>
      {:else if row.role === 'notice'}
        <small class="notice" aria-live="polite"><b>{row.label}</b>{row.text}</small>
      {:else if row.role === 'assistant'}
        <article>
          <div class="row">
            <Mark size={23} /><b>Cline</b><button
              class="icon"
              title="Pin response to notebook"
              onclick={() => pin(row.text)}
            >
              <NotebookPen />
            </button><button title="Copy response" class="icon" onclick={() => copy(row.text, i)}>
              {#if copied === i}<Check />{:else}<Copy />{/if}
            </button>
          </div>
          {#if i === streamIndex || pendingMarkdown === i}
            <div class="markdown stream" use:stream={row.text}></div>
          {:else}
            <div class="markdown">{@html render(row.text)}</div>
          {/if}
        </article>
      {:else}
        {@const issue = row.role === 'error' ? row : undefined}
        {@const savedId = row.text.match(/\[Output ([a-f0-9]{32})\]/)?.[1]}
        <div class:issue={!!issue} data-state={issue?.state} aria-live={issue ? 'polite' : undefined}>
          <details>
            <summary>
              <ChevronRight />
              {#if issue?.state === 'retrying'}<LoaderCircle class="retry-icon" />
              {:else if issue?.state === 'recovered'}<CircleCheck />
              {:else if issue?.state === 'stopped'}<CircleStop />
              {:else if issue}<CircleAlert />
              {:else if row.label?.startsWith('Subagent')}<Network />
              {:else}<Terminal />{/if}
              {row.label ?? 'Reasoning'}<span class="truncate">
                {issue ? row.text.slice(0, 160).split('\n', 1)[0] : row.text.slice(0, 160)}
              </span>
              {#if row.role === 'tool' && row.durationMs !== undefined}
                <time>
                  {row.durationMs < 1000
                    ? row.durationMs + ' ms'
                    : (row.durationMs / 1000).toFixed(1) + ' s'}
                </time>
              {/if}
            </summary>
            <pre>{row.text}</pre>
            {#if row.role === 'result' || row.role === 'error' || row.role === 'tool'}
              <button onclick={() => pin((row.label ?? '') + '\n' + row.text)}>
                <NotebookPen />Pin to notebook
              </button>
            {/if}
          </details>
          {#if savedId}<button onclick={() => openOutput(savedId)}>
              <Activity />View saved output
            </button>{/if}
          {#if row.role === 'tool' && row.progress}
            <div class="live">
              <small>
                <i class="ready"></i>{row.label === 'Subagent' ? 'Subagent activity' : 'Live output'}
              </small>
              <pre use:followOutput={row.progress}></pre>
            </div>
          {/if}
          {#if issue?.retry && i === retryIndex && !busy && editing === undefined}
            <div class="retry-action row">
              <span class="grow">
                {issue.retry === 'continue'
                  ? 'Resume from the last saved step.'
                  : 'Send the original prompt again.'}
              </span>
              <button class="outline" disabled={loading} onclick={retryLast}><RotateCw />Retry</button>
            </div>
          {/if}
        </div>
      {/if}
    {/each}
    {#if busy && !review && !retrying}<small class="working"><i></i>Working…</small>{/if}
    <div class="thread-actions">
      {#if !follow}
        <div class="jump">
          <button title="Jump to latest" aria-label="Jump to latest" onclick={bottom}>
            <ArrowDown />
          </button>
        </div>
      {/if}
      {#if review}
        {#key review.id}
          {#if review.kind === 'question'}<Question item={review} answer={respond} />
          {:else}<ToolApproval
              source={review.source}
              input={review.input}
              name={review.name}
              approve={respond}
            />{/if}
        {/key}
      {/if}
    </div>
  </div>
</div>
