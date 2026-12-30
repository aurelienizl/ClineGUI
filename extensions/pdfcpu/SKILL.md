---
name: pdfcpu
description: Inspect PDF page counts, validate PDFs, merge documents or extract selected pages into a new PDF.
---

In Act, use `run_commands` to check the input first. Replace example filenames with quoted workspace paths.

- Linux: `"$CLINE_DIR/skills/pdfcpu/pdfcpu" --offline --conf disable info "report.pdf"`
- PowerShell: `& "$env:CLINE_DIR\skills\pdfcpu\pdfcpu.exe" --offline --conf disable info "report.pdf"`

Keep the executable and both flags. Replace only the part starting at `info` with the operation you need.

- Keep page 1: `trim -p 1 "report.pdf" "first.pdf"`
- Keep pages 2 through 4: `trim -p 2-4 "report.pdf" "excerpt.pdf"`
- Merge in order, **output first**: `merge "combined.pdf" "report.pdf" "appendix.pdf"`
- Check the result: `validate "combined.pdf"`

Pages start at 1. Check ranges against the page count. Use a fresh output path and never force an overwrite. Validate the new PDF, check its page count with `info` and link it. For encrypted inputs, request an authorized unlocked copy. This tool cannot transcribe pages or perform OCR.
