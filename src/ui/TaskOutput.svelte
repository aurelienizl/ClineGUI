<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import {
    Activity,
    X,
    ChevronLeft,
    ChevronRight,
    SkipForward,
    Trash2,
    Square,
    Copy,
    NotebookPen,
  } from '@lucide/svelte'
  import type { Output, Page } from '../shared/task'
  import { api, getErrorReporter } from './utils'
  let {
    session,
    selected = '',
    close,
    pin,
  }: { session: string; selected?: string; close: () => void; pin: (text: string) => void } = $props()
  let dialog: HTMLDialogElement
  let records = $state<Output[]>([]),
    id = $state(untrack(() => selected)),
    page = $state<Page>()
  let current = $derived(records.find((entry) => entry.id === id))
  let error = $state(''),
    follow = $state(false),
    copied = $state(false)
  const report = getErrorReporter()
  let generation = 0
  function fail(e: unknown) {
    error = report(e, 'Jobs and output')
  }
  async function read(offset = 0) {
    const token = ++generation
    error = ''
    try {
      const next = await api('page', { session, id, offset })
      if (token === generation) {
        page = next
        copied = false
      }
    } catch (e) {
      if (token === generation) fail(e)
    }
  }
  function select(value: string) {
    page = undefined
    id = value
    follow = false
    void read()
  }
  let refreshId = 0
  async function refresh(action: { stop?: string; remove?: string } = {}) {
    const token = ++refreshId
    try {
      const list = await api('outputs', { session, ...action })
      if (token !== refreshId) return
      records = list
      const item = list.find((e) => e.id === id)
      if (!item) {
        if (list[0]) select(list[0].id)
        else {
          page = undefined
          id = ''
          generation++
        }
      } else if (!page || item.bytes !== page.total) await read(follow ? -8192 : page?.start)
    } catch (e) {
      fail(e)
    }
  }
  onMount(() => {
    dialog.showModal()
    void refresh()
    const timer = setInterval(() => {
      if (!error) void refresh()
    }, 1200)
    return () => {
      clearInterval(timer)
      generation++
      refreshId++
    }
  })
  async function copy() {
    try {
      await navigator.clipboard.writeText(page?.text ?? '')
      copied = true
    } catch (e) {
      fail(e)
    }
  }
  const size = (n: number) => n.toLocaleString() + ' B'
</script>

<dialog bind:this={dialog} oncancel={close} aria-label="Jobs and output">
  <header>
    <h2 class="row"><Activity />Jobs and output</h2>
    <button class="icon" aria-label="Close jobs" onclick={close}><X /></button>
  </header>
  {#if error}<div class="error">{error}</div>{/if}
  {#if !records.length}
    <section class="empty">
      <Activity size={26} />
      <h3>No jobs or saved output yet</h3>
      Ask in Act to run a command in the background. Large tool results appear here automatically.
    </section>
  {:else}
    <div class="split">
      <div class="entries">
        {#each records as entry (entry.id)}
          <button class:chosen={entry.id === id} onclick={() => select(entry.id)}>
            <span class="truncate" title={entry.label}>{entry.label}</span>
            <small>
              <i class:ready={entry.state === 'running'} class:failed={entry.state === 'failed'}
              ></i>{entry.state} · {size(entry.bytes)}
            </small>
          </button>
        {/each}
      </div>
      {#if current}
        <div class="viewer">
          <div class="row tools">
            <b class="truncate" title={current.label}>{current.label}</b>
            <div class="grow"></div>
            {#if current.state === 'running'}
              <button class="outline" onclick={() => refresh({ stop: id })}><Square />Stop job</button>
            {:else}
              <button
                class="icon"
                title="Remove output"
                onclick={() => {
                  if (confirm('Delete this saved output?')) void refresh({ remove: id })
                }}
              >
                <Trash2 />
              </button>
            {/if}
          </div>
          <small>
            {new Date(current.started).toLocaleString()} · {current.state}{current.code !== undefined
              ? ' · Exit ' + current.code
              : ''}
          </small>
          {#if current.warning}<small>{current.warning}</small>{/if}
          {#if page}
            {#key page.start}<pre>{page.text || 'No output yet.'}</pre>{/key}
            <div class="row tools">
              <button
                class="icon"
                title="Previous page"
                disabled={!page.start}
                onclick={() => {
                  follow = false
                  void read(Math.max(0, page!.start - 8192))
                }}
              >
                <ChevronLeft />
              </button>
              <small>
                {page.start.toLocaleString()}–{page.next.toLocaleString()} of {size(page.total)}
              </small>
              <button
                class="icon"
                title="Next page"
                disabled={page.next >= page.total}
                onclick={() => {
                  follow = false
                  void read(page!.next)
                }}
              >
                <ChevronRight />
              </button>
              <button
                class="icon"
                title="Latest output"
                class:chosen={follow}
                onclick={() => {
                  follow = true
                  void read(-8192)
                }}
              >
                <SkipForward />
              </button>
              <div class="grow"></div>
              <button
                class="icon"
                title="Pin page to notebook"
                onclick={() => pin(current!.label + '\n' + page!.text)}
              >
                <NotebookPen />
              </button>
              <button class="icon" title="Copy page" onclick={copy}>
                {#if copied}Copied{:else}<Copy />{/if}
              </button>
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(920px, 94vw);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 56px;
    color: var(--sub);
  }
  .split {
    display: grid;
    grid-template-columns: 26% minmax(0, 1fr);
    height: min(610px, 72vh);
  }
  .entries {
    padding: 10px;
    overflow: auto;
    background: var(--bg);
    border-right: 1px solid var(--line);
  }
  .entries button {
    display: block;
    text-align: left;
    width: 100%;
    padding: 12px;
  }
  .entries span {
    display: block;
  }
  .viewer {
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 14px 18px;
  }
  .failed {
    background: var(--error);
  }
  pre {
    flex: 1;
    background: var(--bg);
    overflow: auto;
    padding: 14px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    border-radius: 8px;
    user-select: text;
    font: 12px/1.6 monospace;
  }
  .tools small {
    margin: 0;
  }
</style>
