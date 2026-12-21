.PHONY: up down load incident reset check

up:
	docker compose up -d

down:
	docker compose down -v

load:
	docker compose --profile load run --rm k6

incident:
	SIMULATED_LATENCY_MS=400 docker compose up -d shop-api

reset:
	SIMULATED_LATENCY_MS=0 docker compose up -d shop-api

# Same checks as CI (needs promtool, amtool, otelcol-contrib on PATH).
check:
	promtool check config prometheus/prometheus.yml
	promtool check rules prometheus/rules/*.yml
	promtool test rules prometheus/tests/*.yml
	amtool check-config alertmanager/alertmanager.yml
	otelcol-contrib validate --config otel-collector/config.yaml
	DD_API_KEY=dummy DD_SITE=datadoghq.eu otelcol-contrib validate \
	  --config otel-collector/config.yaml --config otel-collector/config.datadog.yaml
	docker compose config --quiet
