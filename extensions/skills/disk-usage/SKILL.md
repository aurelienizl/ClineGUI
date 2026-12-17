---
description: Trace Linux no-space and read-only filesystem errors to blocks, inodes, quotas or deleted open files.
---

1. Start with the failing path or nearest existing parent in the failing process's mount namespace. Quote paths. Run `findmnt -T PATH -o TARGET,SOURCE,FSTYPE`, `df -hP -- PATH` and `df -iP -- PATH`. Record the mount, free space and free inodes.
2. If blocks are exhausted, start at a suspected application directory. On GNU systems use `du -x -h --max-depth=1 -- DIR | sort -hr | head -n 12`. For inode exhaustion substitute `--inodes` for `-h`. Descend only into the largest relevant child. Avoid expensive scans on busy mounts and report permission gaps.
3. If usage exceeds visible files, check deleted open files with a bounded `lsof +L1` filtered to the affected device when available. Identify owners, then check snapshots, reserved space and hidden mount contents. If space and inodes remain, check the writer's quota and the exact error. For read-only errors inspect mount flags and recent filesystem errors before proposing recovery.
4. Quantify likely reclaimable space and identify the retention owner. Never delete, truncate or remount as a diagnostic step. After approved remediation repeat both capacity checks and verify the original writer recovers.
