<script lang="ts">
  import { Braces, FileText, GitBranch, SquareTerminal } from '@lucide/svelte'
  import Mark from './Mark.svelte'
  let { connected, folder }: { connected: boolean; folder: string } = $props()
</script>

<div class="intro">
  <div class="circuit" aria-hidden="true">
    <svg viewBox="0 0 400 112" fill="none">
      <path
        d="M56 35h46l21 21h49m-98 26h40l26-26m204-21h-46l-21 21h-49m98 26h-40l-26-26"
        stroke="currentColor"
        stroke-width="1.4"
      />
      <g fill="currentColor"><circle cx="123" cy="56" r="3" /><circle cx="277" cy="56" r="3" /></g>
    </svg>
    <div><Braces /></div>
    <div><GitBranch /></div>
    <span><Mark size={54} /></span>
    <div><FileText /></div>
    <div><SquareTerminal /></div>
  </div>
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
    text-align: center;
    margin: 0 12px 26px;
  }
  .circuit {
    position: relative;
    width: min(400px, 100%);
    height: 112px;
    margin: 0 auto 13px;
    display: grid;
    place-items: center;
    isolation: isolate;
  }
  .circuit::before {
    content: '';
    position: absolute;
    inset: -38px -12%;
    background: radial-gradient(var(--dim) 0.8px, transparent 1px) center/13px 13px;
    mask-image: radial-gradient(ellipse, #000 12%, transparent 73%);
    opacity: 0.42;
    z-index: -1;
  }
  .circuit > svg {
    position: absolute;
    width: 100%;
    color: color-mix(in srgb, var(--accent) 45%, var(--line));
    z-index: -1;
  }
  .circuit div,
  .circuit span {
    display: grid;
    place-items: center;
    border: 1px solid var(--edge);
    background: var(--surface);
    box-shadow: 0 3px 8px #0001;
  }
  .circuit div {
    position: absolute;
    height: 34px;
    width: 34px;
    border-radius: 11px;
    color: var(--accent);
  }
  .circuit div:nth-of-type(1) {
    left: 7%;
    top: 16%;
    color: var(--violet);
  }
  .circuit div:nth-of-type(2) {
    left: 13%;
    bottom: 10%;
  }
  .circuit div:nth-of-type(3) {
    right: 7%;
    top: 16%;
    color: var(--amber);
  }
  .circuit div:nth-of-type(4) {
    right: 13%;
    bottom: 10%;
    color: var(--blue);
  }
  .circuit span {
    height: 82px;
    width: 82px;
    border-radius: 26px;
    background: linear-gradient(145deg, var(--tint), var(--surface));
    border-color: color-mix(in srgb, var(--mint) 34%, var(--edge));
    box-shadow:
      0 0 0 7px color-mix(in srgb, var(--mint) 4%, transparent),
      0 0 58px #44d9bd22;
  }
  h1 {
    font-size: clamp(23px, 2.6vw, 36px);
    font-weight: 600;
    letter-spacing: -0.05em;
    margin: 0;
    line-height: 1.26;
  }
  p {
    margin: 10px 0 0;
    color: var(--sub);
    font-size: 14px;
  }
  :global(.split) h1 {
    font-size: 26px;
  }
  @media (max-height: 700px) {
    .circuit {
      height: 90px;
      max-width: 320px;
    }
    .circuit span {
      width: 68px;
      height: 68px;
    }
    .intro {
      margin-bottom: 20px;
    }
  }
</style>
