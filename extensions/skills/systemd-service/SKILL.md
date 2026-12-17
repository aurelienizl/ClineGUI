---
description: Diagnose failed, flapping or unresponsive Linux systemd units and correlate exits with journal events.
---

Use the affected host and the exact unit name. Substitute shell-quoted values for placeholders. For a user unit use the owning account and the user manager.

1. Inspect `systemctl show UNIT -p LoadState -p ActiveState -p SubState -p Result -p ExecMainCode -p ExecMainStatus -p NRestarts -p ActiveEnterTimestamp -p FragmentPath -p DropInPaths`. For a missing unit verify its name, scope and deployment before pursuing runtime failures.
2. Read a bounded window with `journalctl -u UNIT --since '15 minutes ago' -n 60 --utc --no-pager`, adjusting the window to the incident. Find the first failure before any restart loop. Check the boot boundary if the incident predates the current boot.
3. For an execution failure check executable existence and access as the service user. For a dependency failure inspect the named dependency. For a bind failure compare the configured address with `ss -lnt`. For a kill signal check memory limits and OOM events. Look beyond restart limits to identify the cause.
4. Record the first error, time and matching unit state before any approved repair. Avoid resetting failure counters or restarting for diagnosis. Verify the unit stays in its expected state, the restart count stops growing and a bounded application health check succeeds. A successful oneshot can be inactive.
