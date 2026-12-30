---
name: d2
description: Draw architecture diagrams, process flows and network maps as editable D2 source plus SVG or PNG.
---

In Act, use the editor to write `system.d2`. Use short labels and one connection per line. Start with this example and replace the sample names.

```d2
direction: right
Sensor -> Controller: signal
Controller -> Display: status
```

Run one command with `run_commands`. Choose the current shell, quote paths and use a fresh output name.

- Linux: `"$CLINE_DIR/skills/d2/d2" "system.d2" "system.svg"`
- PowerShell: `& "$env:CLINE_DIR\skills\d2\d2.exe" "system.d2" "system.svg"`

For a Typst report, change the output to `system.png` and insert `#image("system.png", width: 100%)` in the .typ file. Keep both files together.

Work offline. Use built-in shapes and fonts. Check existing source for external images and imports before rendering. Avoid URLs, plugins and watch mode. If rendering fails, fix the reported line and retry. Verify the output and link both the editable source and rendered file.
