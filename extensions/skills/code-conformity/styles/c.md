# C coding style

Starter guidance for C translation units and C headers.

- C-01 — Match declarations and definitions, including parameter types and qualifiers. Follow the selected C standard for functions with no parameters.
- C-02 — Make each public header self-contained. Use the project's header guard convention. Keep implementation details out of the public interface.
- C-03 — Use internal linkage for file-local functions and objects unless the build or test contract requires external linkage.
- C-04 — Follow the project's convention for error returns and cleanup. Document ownership and buffer length units where callers could confuse bytes with elements.
- C-05 — Parenthesize macro expressions and their arguments where applicable. Review repeated evaluation before suggesting a replacement.
