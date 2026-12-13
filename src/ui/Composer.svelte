<script lang="ts">
  import { modelFor } from '../shared/profiles'
  import {
    ArrowUp,
    BookOpen,
    Box,
    ChevronDown,
    CodeXml,
    GitPullRequest,
    Paperclip,
    Square,
  } from '@lucide/svelte'
  import type { Profile, Turn } from '../shared/api'
  let {
    text = $bindable(),
    mode = $bindable(),
    profile,
    busy,
    loading,
    empty,
    path,
    send,
    stop,
    openSettings,
    addContext,
  }: {
    text: string
    mode: Turn['mode']
    profile?: Profile
    busy: boolean
    loading: boolean
    empty: boolean
    path: string
    send: () => void
    stop: () => void
    openSettings: () => void
    addContext: () => void
  } = $props()
  let prompt: HTMLTextAreaElement
  export function focus() {
    prompt.focus({ preventScroll: true })
  }
  export function focusEnd() {
    focus()
    prompt.setSelectionRange(text.length, text.length)
    prompt.scrollTop = prompt.scrollHeight
  }

  const starters = [
    {
      icon: BookOpen,
      label: 'Explore codebase',
      prompt:
        'Walk me through this codebase. Explain the main entry points and how the pieces fit together.',
    },
    {
      icon: GitPullRequest,
      label: 'Review changes',
      prompt:
        'Review my local Git changes. Look for regressions and missing tests, and cite files and lines.',
    },
    {
      icon: CodeXml,
      label: 'Write tests',
      prompt:
        'Find an important path in this project with missing test coverage and write focused tests for it.',
    },
  ]
</script>

<div class="box">
  <button
    class="icon"
    title={path ? 'Add file path' : 'Browse files to add context'}
    onclick={addContext}
  >
    <Paperclip />
  </button>
  <textarea
    rows="1"
    aria-label="Prompt"
    bind:this={prompt}
    bind:value={text}
    placeholder={mode === 'plan'
      ? 'Describe what you want to plan…'
      : 'Ask Cline to build, edit, or explain…'}
    onkeydown={(e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault()
        void send()
      }
    }}></textarea>
  {#if busy}<button class="send stop" aria-label="Stop" onclick={stop}>
      <Square fill="currentColor" />
    </button>
  {:else}<button class="send" disabled={loading} title="Send (Enter)" aria-label="Send" onclick={send}>
      <ArrowUp />
    </button>{/if}
</div>
<div class="controls">
  <button class="model" disabled={busy} onclick={openSettings}>
    <Box /><span class="truncate">
      {profile ? modelFor(profile, mode) : 'Set up model'}
    </span><ChevronDown />
  </button>
  <div class="grow"></div>
  <div class="switch">
    {#each ['plan', 'act'] as option}<button
        disabled={busy}
        class:chosen={mode === option}
        onclick={() => (mode = option === 'plan' ? 'plan' : 'act')}
      >
        {option}
      </button>{/each}
  </div>
</div>
{#if empty}
  <div class="starters">
    {#each starters as item}<button
        onclick={() => {
          text = item.prompt
          focus()
        }}
      >
        <item.icon />{item.label}
      </button>{/each}
  </div>
{/if}
