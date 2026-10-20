# Deploying Optimus 3.0 (Docker + Kubernetes)

Two independent runtimes make up the stack:

| Runtime | Image | Port(s) | Entrypoint |
|---|---|---|---|
| API | `optimus/api` | `3100` (HTTP) · `3101` (MCP WebSocket) | `node apps/api/dist/index.js` |
| Web | `optimus/web` | `3000` | `node apps/web/server.js` (Next standalone) |

Both Dockerfiles build from the **monorepo root** context:

```
docker/Dockerfile.api
docker/Dockerfile.web
```

`apps/web/next.config.js` sets `output: 'standalone'`, so the web image ships a
traced, minimal server bundle.

---

## 1. Docker Compose (single host)

Brings up the API, the web dashboard, and real infrastructure
(PostgreSQL, Redis, Kafka, RabbitMQ).

```bash
cp .env.example .env          # fill in provider keys
docker compose up --build -d
```

| Surface | URL |
|---|---|
| Web dashboard | http://localhost:3000 |
| API docs | http://localhost:3100/api/v1/docs |
| MCP WebSocket | `ws://localhost:3101/ws/mcp` |
| RabbitMQ console | http://localhost:15672 |

Provider keys are passed through from the environment; nothing secret is baked
into an image. The message bus defaults to `memory` — set
`OPTIMUS_MESSAGE_TRANSPORT=redis|kafka|rabbitmq` to use a broker.

Build the images standalone:

```bash
docker build -f docker/Dockerfile.api -t optimus/api:3.0.0 .
docker build -f docker/Dockerfile.web -t optimus/web:3.0.0 .
```

> The browser calls `/api/v1/*` **on its own origin** and the Next server proxies
> to the orchestrator named by `ORCHESTRATOR_URL` (`http://api:3100` in Compose,
> `http://optimus-api:3100` in Kubernetes). That is why no `NEXT_PUBLIC_API_URL`
> build arg is needed, and why credentialed requests never hit CORS or cross-port
> cookie rules. Only set that build arg when the frontend must call a **separate**
> API origin, and then allow that origin via `CORS_ORIGIN` on the API.
> `NEXT_PUBLIC_*` values are inlined at **build** time, so a change means a
> rebuild.

---

## 2. Kubernetes

Manifests live in `deploy/k8s/` and are aggregated by Kustomize.

```
deploy/k8s/
  00-namespace.yaml         namespace optimus
  01-config.yaml            ConfigMap (non-secret config)
  02-secret.example.yaml    Secret template  ← copy & fill in
  10-postgres.yaml          Postgres HA (CloudNativePG: primary + 2 replicas)
  11-redis.yaml             Redis HA (3 nodes, Sentinel) + script ConfigMap
  12-kafka.yaml             3-broker KRaft Kafka cluster            (optional)
  13-rabbitmq.yaml          3-node RabbitMQ cluster (quorum queues) (optional)
  20-api.yaml               API Deployment (3×) + Service + HPA + PDB
  21-web.yaml               Web Deployment (2×) + Service + HPA
  30-ingress.yaml           Ingress load balancer (nginx)
  kustomization.yaml        entrypoint
```

### Prerequisites

- a cluster (any conformant distro) and `kubectl`
- an **ingress controller** for the load balancer, e.g. ingress-nginx:
  ```bash
  kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/cloud/deploy.yaml
  ```
- a default StorageClass (for the Postgres/Redis/Kafka/RabbitMQ PVCs)
- the images pushed to a registry your cluster can pull
- the **CloudNativePG operator** for HA Postgres (one-time, cluster-scoped):
  ```bash
  kubectl apply --server-side -f \
    https://raw.githubusercontent.com/cloudnative-pg/cloudnative-pg/release-1.24/releases/cnpg-1.24.0.yaml
  ```

### Create the secret

```bash
cd deploy/k8s
cp 02-secret.example.yaml 02-secret.yaml
# edit 02-secret.yaml (JWT_SECRET, provider keys, DB password…)
kubectl apply -f 02-secret.yaml
```

### Deploy

```bash
# point the manifests at your images
cd deploy/k8s
kustomize edit set image optimus/api=ghcr.io/you/optimus-api:3.0.0
kustomize edit set image optimus/web=ghcr.io/you/optimus-web:3.0.0
cd ../..
kubectl apply -k deploy/k8s
kubectl -n optimus rollout status deployment/optimus-api
kubectl -n optimus rollout status deployment/optimus-web
```

Render without applying:

```bash
kubectl kustomize deploy/k8s   # or: pnpm k8s:render
```

### The load balancer

The Ingress (`30-ingress.yaml`) is the single entrypoint. It routes by path:

| Path | Backend | Notes |
|---|---|---|
| `/api` | `optimus-api:3100` | REST API |
| `/ws` | `optimus-api:3101` | MCP WebSocket (long timeouts) |
| `/` | `optimus-web:3000` | Dashboard |

Set the host (and TLS) in `30-ingress.yaml`. Nothing else is required: the web
pods proxy `/api/v1/*` to `optimus-api:3100` over the cluster network
(`ORCHESTRATOR_URL`, already set in `21-web.yaml`), so the browser only ever
talks to the ingress host and no public API origin has to be baked into the
image.

Traffic balancing happens twice:
- L4/L7 — the ingress controller (Service type `LoadBalancer` in cloud) spreads
  requests across API/web pods.
- Within a Node — `topologySpreadConstraints` keep replicas on separate nodes.

### Scaling

`20-api.yaml` and `21-web.yaml` include HPAs:

- API: 3 → 12 replicas, scale on CPU 65% / memory 75%
- Web: 2 → 8 replicas, scale on CPU 70%

A `PodDisruptionBudget` (`minAvailable: 2`) keeps the API available during node
drains and rolling updates.

### Production-grade HA data tier

The data tier is not single-replica. Every store survives losing a node:

| Store | Topology | Failover | App contract |
|---|---|---|---|
| PostgreSQL | CloudNativePG: 1 primary + 2 replicas, 1 **synchronous** standby | operator promotes a replica automatically | `DATABASE_URL` → `optimus-postgres-rw`; `DATABASE_REPLICA_URLS` → `optimus-postgres-ro` |
| Redis | 3 pods, each `redis-server` + `redis-sentinel` | Sentinel quorum promotes a replica | `REDIS_SENTINELS` (3 sentinels) + `REDIS_SENTINEL_MASTER`; `REDIS_URL` stays as fallback |
| Kafka | 3 KRaft brokers, RF 3 / min ISR 2 | controller quorum tolerates 1 broker loss | `KAFKA_BROKERS` → all 3 broker pods |
| RabbitMQ | 3-node cluster, `default_queue_type = quorum` | quorum queues replicate + `pause_minority` | `RABBITMQ_URL` |

Postgres is the only piece that needs an operator. Apply the bootstrap Secret
for the CNPG app user (keys `username`/`password`) **before** the Cluster — it is
the second document in `02-secret.example.yaml`, and its password must match the
one in `DATABASE_URL`.

Redis Sentinel is opt-in and backward compatible: the `RedisDriver` routes
through Sentinel when `REDIS_SENTINELS` is set and keeps using the plain
`REDIS_URL` otherwise. No code change is needed to switch between them.

> Pointing at managed services instead? Set `postgres.enabled`, `redis.enabled`,
> `kafka.enabled`, `rabbitmq.enabled` to `false` and override the endpoints.

---

## 3. Helm

The same stack ships as a chart at `deploy/helm/optimus/`, so you can template
namespaces, values, and the data-tier toggles instead of editing YAML.

```bash
# from the repo root
helm install optimus deploy/helm/optimus \
  --namespace optimus --create-namespace \
  --set api.image.repository=ghcr.io/you/optimus-api \
  --set web.image.repository=ghcr.io/you/optimus-web \
  --set config.publicUrl=https://optimus.example.com
```

Preview without installing:

```bash
helm template optimus deploy/helm/optimus --namespace optimus
helm lint deploy/helm/optimus
```

Key `values.yaml` knobs:

| Value | Default | Purpose |
|---|---|---|
| `api.replicaCount` / `api.autoscaling.*` | `3` / on | API pods + HPA (3→12) |
| `web.replicaCount` / `web.autoscaling.*` | `2` / on | Web pods + HPA (2→8) |
| `postgres.enabled` / `postgres.instances` | `true` / `3` | CloudNativePG cluster |
| `redis.enabled` / `redis.replicas` | `true` / `3` | Sentinel Redis |
| `kafka.enabled` / `kafka.replicas` | `true` / `3` | KRaft Kafka |
| `rabbitmq.enabled` / `rabbitmq.replicas` | `false` / `3` | RabbitMQ cluster |
| `secrets.existingSecret` | `<release>-secrets` | Secret to reference (recommended) |
| `secrets.create` | `false` | Dev-only: template a Secret from `secrets.data` |
| `config.*` | — | non-secret ConfigMap values (transport, CORS, public URL) |
| `ingress.*` | nginx, TLS on | host, class, annotations, TLS secret |

Credentials are **never** templated unless you explicitly set
`secrets.create=true`; by default the chart references an existing Secret so
values files stay free of secrets.

Both paths (`deploy/k8s` Kustomize and `deploy/helm/optimus`) deploy the same
resources under the same names when the release is named `optimus` — pick one.

---

## 4. CI/CD

- **`.github/workflows/ci.yml`** — on push/PR: build, unit tests, evals, and a
  **Docker image build** (no push) so broken Dockerfiles fail fast.
- **`.github/workflows/cd.yml`** — on `v*` tags (or manual dispatch):
  1. builds & pushes `ghcr.io/<owner>/optimus-{api,web}:<tag>` (+ `latest`)
  2. sets the image tags via `kustomize edit set image`
  3. `kubectl apply -k deploy/k8s` and waits for rollouts
  4. rolls back on failure

Required repo configuration:

| Kind | Name | Purpose |
|---|---|---|
| Secret | `KUBE_CONFIG` | base64-encoded kubeconfig |
| Variable | `NEXT_PUBLIC_API_URL` | public URL baked into the web image |

Tag a release to ship:

```bash
git tag v3.0.0 && git push origin v3.0.0
```

---

## 4. Configuration reference

| Variable | Where | Notes |
|---|---|---|
| `ORCHESTRATOR_URL` | web | server-side API target for the `/api/v1/*` proxy |
| `NEXT_PUBLIC_API_URL` | web **build arg** | optional; set only to bypass the proxy and call a separate API origin |
| `PORT` / `HOST` | API | `3100` / `0.0.0.0` |
| `MCP_WS_PORT` | API | `3101` |
| `REDIS_URL` | API | Redis for cache/queue/locks (single-node fallback) |
| `REDIS_SENTINELS` | API | optional `host:port,…` list — enables HA Sentinel mode |
| `REDIS_SENTINEL_MASTER` | API | Sentinel master group name (default `optimus-master`) |
| `DATABASE_URL` | API | PostgreSQL primary (falls back to `~/.optimus` JSON if unset) |
| `DATABASE_REPLICA_URLS` | API | optional comma-separated read replicas for SELECTs |
| `KAFKA_BROKERS` | API | comma-separated brokers |
| `RABBITMQ_URL` | API | AMQP URL |
| `OPTIMUS_MESSAGE_TRANSPORT` | API | `memory` \| `redis` \| `kafka` \| `rabbitmq` |
| `CORS_ORIGIN` | API | empty or `*` reflects the request origin (required with credential cookies); comma-separated allowlist otherwise. Only consulted when `NEXT_PUBLIC_API_URL` is set |
| `JWT_SECRET` | API | signs session JWTs — **set it**, or each restart invalidates every session |
| `MASTER_API_KEY` | API | admin API key (with `REQUIRE_AUTH=true`) |
| `OPTIMUS_COOKIE_SECURE` | API | `auto` (default, Secure only over HTTPS) \| `always` \| `never` |

---

## Notes & limitations

- The Kafka/RabbitMQ/Postgres/Redis manifests are **highly available** (see the
  HA table above). You can still drop any of them from `kustomization.yaml` (or
  disable them in Helm) and point the env vars at managed services instead.
- The CloudNativePG Postgres requires its operator to be installed first; the
  other three stores are self-contained and need no operator.
- The API image ships the built workspace tree (pnpm workspace links must stay
  intact), so it is larger than a single-package image. The web image is slim
  thanks to Next standalone output.
- The API writes durable state (sessions, workflows, plugin storage) under
  `~/.optimus`. In Kubernetes this is an `emptyDir`, so it is per-pod and
  ephemeral — mount a shared PVC (or rely on Postgres/Redis) if you need it to
  persist across restarts.
