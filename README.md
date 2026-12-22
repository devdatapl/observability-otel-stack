# observability-otel-stack

Observability lab around `shop-api`: **OpenTelemetry Collector** as the single telemetry
pipeline, Prometheus + Alertmanager, Jaeger, Loki and Grafana, **SLO-based burn-rate alerting
with unit tests**, a k6 load test and a runbook for an incident drill. The same collector
config can export to **Datadog** through an overlay, without touching the application.

![Output of the checks in observability-otel-stack](docs/images/demo.png)

*The alert rules have unit tests, like code. From the CI log, shortened.*

## Architecture

```mermaid
flowchart LR
    APP["shop-api<br/>/metrics · OTLP traces · JSON logs"]
    subgraph COL["OpenTelemetry Collector"]
        R1[OTLP receiver] --> P[memory_limiter · batch]
        R2[file_log: docker JSON<br/>trace_id → record] --> P
        P --> SM[span_metrics]
    end
    APP -- OTLP --> R1
    APP -- stdout --> R2
    P --> J[Jaeger]
    P --> L[Loki OTLP]
    SM --> PR
    APP -- scrape --> PR[Prometheus<br/>SLO rules]
    PR --> AM[Alertmanager<br/>page / ticket]
    PR & J & L --> G[Grafana]
    P -. overlay .-> DD[(Datadog)]
```

## Quick start

```bash
docker compose up -d
make load                       # 10 minutes of traffic
open http://localhost:3000      # dashboard "shop-api — SLO & RED"
```

Incident drill (latency regression → alert → trace → log → root cause): see
[`docs/runbook-shop-api-slo.md`](docs/runbook-shop-api-slo.md).

## SLOs and alerting

| SLO | Objective | SLI |
|---|---|---|
| Availability | 99.5 % of requests are not 5xx (30 days) | `shop_api:error_ratio:rate<window>` |
| Latency | 95 % of requests complete within 250 ms | `shop_api:slow_ratio:rate<window>` |

Alerts use **multi-window, multi-burn-rate** rules (Google SRE Workbook): *page* at burn rate
14.4 over 1 h and 5 min, *ticket* at 6 over 6 h and 30 min. Health probes are excluded from the
SLI, 404s are not errors. Alertmanager routes pages and tickets differently, and inhibits burn
alerts while the scrape target is down.

**Alerts have unit tests** (`promtool test rules`): 10 % errors must page, 0.2 % must stay
silent, 80 % slow requests must page on latency, a missing target must page. A refactoring of a
recording rule cannot quietly break a page.

## Design decisions

**One collector instead of agents per backend.** The application speaks OTLP and writes JSON to
stdout, nothing else. Which backend receives the data is collector configuration. The Datadog
overlay (`config.datadog.yaml`) adds the Datadog exporter and the Datadog connector (APM trace
metrics) by config merge; switching vendors or running both during a migration needs no code
change and no redeploy of the service.

**Metrics from the service *and* from spans.** The service exposes route-templated Prometheus
metrics, which are the SLO source. `span_metrics` additionally derives RED metrics from traces,
which covers services that are traced but have no `/metrics`. The SLO deliberately relies on
the service metrics: they do not depend on trace sampling.

**Logs correlated with traces in the pipeline.** The collector parses the Docker envelope and
the application JSON, sets the record's `trace_id`/`span_id` and severity, and keeps only
containers that opted in via a compose label. In Grafana, a log line links to its trace and a
span links to its logs. `trace_id` becomes Loki *structured metadata*, never a label, because a
label per trace would explode the index.

**Jaeger instead of Tempo for traces.** In a local lab Jaeger v2 (itself built on the
collector) is a single container with in-memory storage. In production with Grafana, Tempo on
object storage would be the more cost-effective choice for long retention.

**Tested, not just linted.** The log pipeline was verified by running the collector against
sample Docker log files (JSON line with trace ID, plain-text line, foreign container, container
without labels) and checking the exported records.

## Repository layout

```
otel-collector/      config.yaml + Datadog overlay
prometheus/          scrape config, SLO rules, rule unit tests
alertmanager/        routing (page/ticket), inhibition, local webhook sink
grafana/             provisioned data sources (trace↔log links) and dashboard
loki/  k6/  docs/    log backend, load test, runbook
```

## Limitations

- Local lab with single-node backends and no persistence guarantees.
- Reading Docker log files requires running the collector as root. In Kubernetes, the
  collector runs as a DaemonSet reading `/var/log/pods` with the `k8sattributes` processor.
- No tail-based sampling; at higher traffic, keeping all error and slow traces while sampling
  the rest would be the next step.
- The 30-day error budget is shown as a burn rate, not as a remaining budget over a calendar
  month (that needs 30 days of data or a tool such as Sloth/Pyrra to generate the rules).
