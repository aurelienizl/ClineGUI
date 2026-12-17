---
description: Investigate Linux latency, CPU saturation, memory pressure, OOM kills and I/O stalls.
---

1. On the affected host record `date -u`, `uptime`, `nproc` and `free -h`. Sample `vmstat 1 5` if installed. Ignore its first row of averages since boot. Compare subsequent rows with the incident window. Load includes tasks blocked on I/O.
2. For sustained runnable queues and low idle CPU, identify likely consumers with `ps -eo pid,comm,pcpu,rss --sort=-pcpu | head -n 12`. Process CPU here is a lifetime average. Confirm a suspect with an interval sample.
3. For low available memory with active swap traffic, inspect the largest RSS values and recent kernel OOM events. In a constrained service inspect its cgroup v2 memory.current, memory.max and memory.events. Check whether counters increase during the symptom. Cached memory alone does not establish pressure.
4. For blocked tasks or elevated I/O wait, inspect `/proc/pressure/io` and, if available, `iostat -xz 1 3`. Match the busy device to the affected mount. In containers compare CPU quotas and throttling deltas with host capacity.
5. Report the saturated resource, time interval, affected process or cgroup and supporting measurements. If samples look healthy, ask for historical metrics at the failure time. Avoid load tests, cache drops and process kills.
