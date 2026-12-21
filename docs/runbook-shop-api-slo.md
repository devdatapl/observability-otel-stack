# Runbook: shop-api SLO alerts

Applies to `ShopApiErrorBudgetBurn*`, `ShopApiLatencyBudgetBurn*` and `ShopApiTargetDown`.

**Principle: mitigate first, investigate second.** If the last change correlates with the
start of the burn, roll it back (revert the promotion commit in the GitOps repository) before
searching for the root cause.

## Availability

1. **Scope.** Dashboard *shop-api — SLO & RED* → panel *Errors (5xx ratio)*. One route or all?
   - All routes at once → platform problem (node, network, dependency). Check pod restarts and
     events: `kubectl -n shop-prod get events --sort-by=.lastTimestamp`.
   - One route → application problem in that handler.
2. **Recent changes.** Compare the start of the burn with the latest promotion
   (`git log environments/` in the GitOps repo) and Argo CD sync history.
3. **Logs.** Logs panel or Explore → Loki:
   `{service_name="shop-api"} | status >= 500`
   Each line carries `trace_id`; *TraceID* opens the request in Jaeger.
4. **Mitigate.** Revert the promotion or scale up if the errors correlate with saturation.

## Latency

1. **Which route?** Panel *p95 by route*.
2. **Saturation or code?**
   - CPU throttling / high CPU / HPA at max replicas → saturation. Raise requests or `maxReplicas`.
   - Latency rises with normal CPU → slow code path or slow dependency.
3. **Find the slow span.** Jaeger → service `shop-api`, min duration `250ms`. The span tree
   shows whether time is spent in the handler itself or in a downstream call.
4. **Confirm with logs.** From the span, *Logs for this span* opens the log lines of the same
   trace (Grafana trace-to-logs).

### Reproduce locally (drill)

```bash
make incident                                                   # SIMULATED_LATENCY_MS=400
docker compose --profile load run --rm -e REPORT_SHARE=1 k6     # all traffic on the slow route
```

Expected: p95 of `/api/v1/reports/inventory-value` jumps to about 400 ms within a minute, the
k6 threshold `p(95)<250` fails, and `ShopApiLatencyBudgetBurnFast` fires after roughly
7 minutes (5-minute window + `for: 2m`). Walk through steps 1–4 above, then `make reset`.

With the default `REPORT_SHARE=0.3`, only about 30 % of requests are slow. That is far below the
page threshold (72 % slow) and right at the ticket threshold (30 %): a partial regression of this
size never pages and may open a ticket. This is the intended behaviour of multi-burn-rate
alerting, and a good question to discuss: is 250 ms on the report route the right objective?

## Target down

No scrape means no SLO evaluation. Check in this order: pod status, readiness probe, the
NetworkPolicy (monitoring namespace must be allowed), and the ServiceMonitor selector.
SLO burn alerts are inhibited while this alert fires, to avoid duplicate pages.
