<script lang="ts">
  import { EditorView } from '@codemirror/view'
  import { MergeView } from '@codemirror/merge'
  import { oneDark } from '@codemirror/theme-one-dark'
  import { EditorState } from '@codemirror/state'
  import type { Diff } from '../shared/api'
  let { diff }: { diff: Diff } = $props()
  function show(parent: HTMLElement, diff: Diff) {
    const extensions = [
      EditorView.editable.of(false),
      EditorState.readOnly.of(true),
      oneDark,
      EditorView.lineWrapping,
    ]
    const view = new MergeView({
      parent,
      diffConfig: { timeout: 45, scanLimit: 350 },
      a: { doc: diff.leftContent, extensions },
      b: { doc: diff.rightContent, extensions },
    })
    // Keep the entire file scrollable, opening near the first change.
    const first = view.chunks[0]
    if (first?.fromA) {
      view.a.dispatch({
        effects: EditorView.scrollIntoView(Math.min(first.fromA, view.a.state.doc.length), {
          y: 'center',
        }),
      })
    }
    return { destroy: () => view.destroy() }
  }
</script>

<div class="diff" use:show={diff}></div>
