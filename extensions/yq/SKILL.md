---
name: yq
description: Query, filter and convert local YAML, JSON, XML, CSV or TSV data. Preview targeted configuration changes.
---

In Act, use `run_commands`. Start with a specific field. Replace the filename and field path. Quote the expression with single quotes.

- Linux: `"$CLINE_DIR/skills/yq/yq" '.equipment.speed' "settings.yaml"`
- PowerShell: `& "$env:CLINE_DIR\skills\yq\yq.exe" '.equipment.speed' "settings.yaml"`

Keep the executable and replace the arguments as needed.

- List top-level keys: `'keys' "settings.yaml"`
- First array item: `'.devices[0].name' "settings.yaml"`
- All active names: `'.devices[] | select(.active == true) | .name' "settings.yaml"`
- Preview a change: `'.equipment.speed = 25' "settings.yaml"`
- Convert YAML to JSON: `-o=json '.' "settings.yaml"`
- Read XML as JSON: `-p=xml -o=json '.' "settings.xml"`

A missing key may return null. Check keys and spelling before retrying. Output goes to stdout. For small, non-sensitive results, use the editor to save a new file, then query it to verify. Avoid in-place edits, shell redirection, credentials, environment lookups and expressions loaded from untrusted files. Stay offline.
