<script lang="ts">
  import { tick } from 'svelte'
  import CommandMenu from './CommandMenu.svelte'
  import type { Instruction } from '../shared/customization'
  import { commandPrefix } from '../shared/commands'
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
    SquareSlash,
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
    openCustomize,
    folder,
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
    openCustomize: () => void
    folder: string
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

  let menu = $state<ReturnType<typeof CommandMenu>>()
  let editingCommand = $state(false)
  const prefix = $derived(commandPrefix(text))
  function updateMenu() {
    const match = commandPrefix(prompt.value)
    editingCommand =
      !!match && prompt.selectionStart <= match.length && prompt.selectionStart === prompt.selectionEnd
  }
  function showCommands() {
    if (!prefix) text = '/' + (text ? ' ' + text : '')
    const position = commandPrefix(text)?.length ?? 1
    tick().then(() => {
      focus()
      prompt.setSelectionRange(position, position)
      editingCommand = true
    })
  }
  function chooseCommand(item: Instruction) {
    const suffix = text.slice(prefix?.length ?? 0).trimStart()
    text = '/' + item.kind + ' ' + item.command + ' ' + suffix
    editingCommand = false
    tick().then(focusEnd)
  }

  const starters = [
    {
      icon: BookOpen,
      label: 'Explore codebase',
      detail: 'Trace the main entry points',
      prompt:
        'Walk me through this codebase. Explain the main entry points and how the pieces fit together.',
    },
    {
      icon: GitPullRequest,
      label: 'Review changes',
      detail: 'Check your Git diff for issues',
      prompt:
        'Review my local Git changes. Look for regressions and missing tests, and cite files and lines.',
    },
    {
      icon: CodeXml,
      label: 'Write tests',
      detail: 'Cover important edge cases',
      prompt:
        'Find an important path in this project with missing test coverage and write focused tests for it.',
    },
  ]
</script>

<div class="box">
  {#if editingCommand && prefix && !busy && !loading}
    {#key folder}<CommandMenu
        bind:this={menu}
        query={text.slice(0, prefix.length)}
        choose={chooseCommand}
        dismiss={() => (editingCommand = false)}
        customize={() => {
          editingCommand = false
          openCustomize()
        }}
      />{/key}
  {/if}
  <button
    class="icon"
    title={path ? 'Add file path' : 'Browse files to add context'}
    onclick={addContext}
  >
    <Paperclip />
  </button>
  <button
    class="icon slash"
    title="Skills and workflows (/)"
    aria-label="Insert command"
    disabled={busy || loading}
    onclick={showCommands}
  >
    <SquareSlash />
  </button>
  <textarea
    rows="1"
    aria-label="Prompt"
    bind:this={prompt}
    bind:value={text}
    placeholder={mode === 'plan'
      ? 'Describe what you want to plan…'
      : 'Ask Cline or type / for commands…'}
    oninput={updateMenu}
    onclick={updateMenu}
    onblur={() => (editingCommand = false)}
    aria-autocomplete="list"
    onkeydown={(e) => {
      if (e.isComposing) return
      if (menu?.handle(e)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.key === 'Enter' && !e.shiftKey) {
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
        aria-pressed={mode === option}
        title={option === 'plan' ? 'Explore and plan without editing files' : 'Edit files and run tools'}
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
        <span class="starter-icon"><item.icon /></span><span>
          {item.label}<small>{item.detail}</small>
        </span>
      </button>{/each}
  </div>
{/if}
