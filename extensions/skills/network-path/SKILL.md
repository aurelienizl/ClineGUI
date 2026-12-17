---
description: Isolate DNS, routing, TCP, TLS and HTTP failures from the affected client's network context.
---

Use the exact authorized endpoint, port and client host or container. Test from the failing client's namespace. If only another vantage point is available, label it. Use a known safe health endpoint without credentials. Stop at the first failing layer.

1. Compare `getent ahosts HOST | head` with expected records. Check IPv4 and IPv6 separately when results differ. Check the selected route with `ip route get ADDRESS` or `ip -6 route get ADDRESS`.
2. For HTTP services run `curl -sS -o /dev/null --connect-timeout 3 --max-time 8 -w 'http=%{http_code} dns=%{time_namelookup} tcp=%{time_connect} tls=%{time_appconnect} total=%{time_total}\n' URL`. Quote the URL. Timings are cumulative. Account for proxies without printing their credentials.
3. A refusal suggests a missing listener or active rejection. On the authorized server compare `ss -lnt` with the expected bind address and port. A timeout alone cannot identify a firewall. For TLS errors check client time, trust chain, certificate names and expiry. Keep certificate verification enabled.
4. If DNS is suspect and an expected address is known, repeat with `--resolve HOST:PORT:ADDRESS` to preserve the hostname and SNI on a direct connection. An HTTP response confirms a responder was reached. Distinguish proxy, upstream and application errors using a timestamp or request ID.
5. Report the source, endpoint, last successful layer, first failure and next discriminating check. Retest the original URL after an approved fix.
