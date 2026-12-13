<script lang="ts">
  import { MessageSquare, Search, Trash2 } from '@lucide/svelte'
  import type { Task } from '../shared/api'
  let {
    tasks,
    session,
    disabled,
    query = $bindable(),
    resume,
    remove,
  }: {
    tasks: Task[]
    session?: string
    disabled: boolean
    query: string
    resume: (task: Task) => void
    remove: (task: Task) => void
  } = $props()
  let search: HTMLInputElement
  const filter = $derived(query.trim().toLowerCase())
  const matchingTasks = $derived(tasks.filter((task) => task.title.toLowerCase().includes(filter)))
  export function focusSearch() {
    search.focus()
  }
</script>

<div class="search">
  <Search /><input placeholder="Search tasks" bind:this={search} bind:value={query} /><kbd> Ctrl K </kbd>
</div>
<div class="scroll history">
  {#each matchingTasks as task (task.id)}
    <div class="task" class:active={session === task.id}>
      <button
        class="nav"
        {disabled}
        title={task.title + ' · ' + new Date(task.date).toLocaleString()}
        onclick={() => resume(task)}
      >
        <MessageSquare /><span class="truncate">{task.title}</span>
      </button>
      <button class="icon delete" {disabled} title="Delete task" onclick={() => remove(task)}>
        <Trash2 />
      </button>
    </div>
  {:else}<p class="hint">{query ? 'No matching tasks' : 'No recent tasks'}</p>{/each}
</div>
