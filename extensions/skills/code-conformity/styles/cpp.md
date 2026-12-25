# C++ coding style

Starter guidance for C++ translation units, headers and modules. Use features supported by the selected C++ standard.

- CPP-01 — Keep public headers self-contained. Follow local include or module import conventions. Avoid broad namespace directives in public headers.
- CPP-02 — Express ownership and lifetime clearly. Prefer scope-bound resource management and value semantics where appropriate.
- CPP-03 — Mark intentional overrides with override or final where supported. Check const qualification against the interface contract.
- CPP-04 — Prefer named casts that express intent. Review narrowing conversions and require a documented range where needed.
- CPP-05 — Follow the project's error handling and exception policy. Verify that proposed changes preserve public interfaces and binary compatibility requirements.
