<script lang="ts">
  let { size = 28 } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" fill="none">
  <path d="M32 17V8" stroke="var(--mint)" stroke-width="4" /><circle
    cx="32"
    cy="7"
    r="4"
    fill="var(--mint)"
  />
  <rect x="1" y="27" width="62" height="17" rx="5" fill="var(--mint)" />
  <rect x="7" y="14" width="50" height="42" rx="14" fill="var(--mint)" />
  <rect x="13" y="22" width="38" height="25" rx="9" fill="#102226" />
  <path d="M23 31v7m18-7v7" stroke="#77f2d3" stroke-width="5" stroke-linecap="round" />
  <path d="M18 53v8l11-8" fill="var(--mint)" />
</svg>
