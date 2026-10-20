# Optimus 3.0 — Deployment Stack

> **Version:** 0.1.0-alpha  
> **Tiers:** Development → Team → Organization → Enterprise

---

## 1. Deployment Tiers

### 1.1 Development Tier (Single Node, In-Memory)

```bash
# Prerequisites
node >= 20.0.0
pnpm >= 9.0.0

# Clone and install
git clone https://github.com/Optimus/optimus-3.0
cd optimus-3.0
cp .env.example .env
pnpm install
pnpm build

# Start development server
pnpm dev
```

**Architecture:**
```
┌───────────────────────────────────────┐
│        Single Machine (Laptop)         │
│                                         │
│  ┌─────────────────────────────────┐   │
│  │  Optimus Server (Single Process)   │   │
│  │  - Everything in-memory         │   │
│  │  - Agent Registry (Map)         │   │
│  │  - HNSW Index (In-Memory)       │   │
│  │  - Q-Table (In-Memory)          │   │
│  │  - Cost History (In-Memory)     │   │
│  │  - File System (Brain Dir)      │   │
│  └─────────────────────────────────┘   │
│                                         │
│  ┌──────────┐  ┌──────────────────┐    │
│  │ Ollama   │  │ Fastify Server   │    │
│  │ (Local)  │  │ Port 3100        │    │
│  └──────────┘  └──────────────────┘    │
└───────────────────────────────────────┘
```

### 1.2 Team Tier (Single Node + PostgreSQL)

```yaml
# docker-compose.yml (Team Tier)
version: '3.8'
services:
  Optimus:
    build: .
    ports:
      - "3100:3100"
    environment:
      - DATABASE_URL=postgresql://Optimus:Optimus@postgres:5432/Optimus
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - DEEPSEEK_API_KEY=${DEEPSEEK_API_KEY}
    depends_on:
      postgres:
        condition: service_healthy
    volumes:
      - mimo-brain:/root/.mimo/brain
    restart: unless-stopped

  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: Optimus
      POSTGRES_PASSWORD: ${DB_PASSWORD:-mimo}
      POSTGRES_DB: Optimus
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U Optimus"]
      interval: 5s
      timeout: 5s
      retries: 5
    restart: unless-stopped

volumes:
  pgdata:
  mimo-brain:
```

### 1.3 Organization Tier (Multi-Node + Redis + PostgreSQL)

```yaml
# docker-compose.yml (Organization Tier)
version: '3.8'
services:
  load-balancer:
    image: haproxy:3.0
    ports:
      - "80:80"
    volumes:
      - ./haproxy.cfg:/usr/local/etc/haproxy/haproxy.cfg
    depends_on:
      - mimo-1
      - mimo-2
      - mimo-3

  mimo-1:
    build: .
    environment:
      - DATABASE_URL=postgresql://Optimus:${DB_PASSWORD}@postgres:5432/Optimus
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379
      - NODE_ENV=production
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
    volumes:
      - mimo-brain:/data/Optimus/brain
    restart: unless-stopped

  mimo-2:
    build: .
    environment:
      - DATABASE_URL=postgresql://Optimus:${DB_PASSWORD}@postgres:5432/Optimus
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379
      - NODE_ENV=production
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
    volumes:
      - mimo-brain:/data/Optimus/brain
    restart: unless-stopped

  mimo-3:
    build: .
    environment:
      - DATABASE_URL=postgresql://Optimus:${DB_PASSWORD}@postgres:5432/Optimus
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379
      - NODE_ENV=production
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
    volumes:
      - mimo-brain:/data/Optimus/brain
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    command: redis-server --requirepass ${REDIS_PASSWORD:-mimo}
    ports:
      - "6379:6379"
    volumes:
      - redis-data:/data
    restart: unless-stopped

  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: Optimus
      POSTGRES_PASSWORD: ${DB_PASSWORD:-mimo}
      POSTGRES_DB: Optimus
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U Optimus"]
      interval: 5s
      timeout: 5s
      retries: 5
    restart: unless-stopped

volumes:
  pgdata:
  redis-data:
  mimo-brain:
```

### 1.4 Enterprise Tier (Kubernetes)

```yaml
# kubernetes/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mimo-api
  labels:
    app: Optimus
    component: api
spec:
  replicas: 5
  selector:
    matchLabels:
      app: Optimus
      component: api
  template:
    metadata:
      labels:
        app: Optimus
        component: api
    spec:
      containers:
      - name: api
        image: Optimus/api:2.5
        ports:
        - containerPort: 3100
          name: http
        - containerPort: 9090
          name: metrics
        env:
        - name: REDIS_URL
          valueFrom:
            secretKeyRef:
              name: mimo-secrets
              key: redis-url
        - name: DATABASE_URL
          valueFrom:
            secretKeyRef:
              name: mimo-secrets
              key: database-url
        - name: ANTHROPIC_API_KEY
          valueFrom:
            secretKeyRef:
              name: provider-keys
              key: anthropic
        - name: OPENAI_API_KEY
          valueFrom:
            secretKeyRef:
              name: provider-keys
              key: openai
        - name: NODE_ENV
          value: "production"
        resources:
          requests:
            memory: "512Mi"
            cpu: "500m"
          limits:
            memory: "2Gi"
            cpu: "2"
        livenessProbe:
          httpGet:
            path: /api/v1/health
            port: 3100
          initialDelaySeconds: 15
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /api/v1/health
            port: 3100
          initialDelaySeconds: 5
          periodSeconds: 5
        volumeMounts:
        - name: brain
          mountPath: /data/Optimus/brain
      volumes:
      - name: brain
        persistentVolumeClaim:
          claimName: mimo-brain-pvc
---
apiVersion: v1
kind: Service
metadata:
  name: mimo-api
spec:
  selector:
    app: Optimus
    component: api
  ports:
  - port: 3100
    targetPort: 3100
    name: http
  - port: 9090
    targetPort: 9090
    name: metrics
  type: ClusterIP
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: mimo-api-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: mimo-api
  minReplicas: 3
  maxReplicas: 20
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
  - type: Resource
    resource:
      name: memory
      target:
        type: Utilization
        averageUtilization: 80
---
# kubernetes/pvc.yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: mimo-brain-pvc
spec:
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 10Gi
---
# kubernetes/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: mimo-config
data:
  OPTIMUS_LOG_LEVEL: "warn"
  OPTIMUS_TENANT_MODE: "multi"
  OPTIMUS_SWARM_TOPOLOGY: "hierarchical-mesh"
  OPTIMUS_PIPELINE_ENABLED: "true"
  OPTIMUS_METRICS_ENABLED: "true"
---
# kubernetes/secrets.yaml (manage with sealed-secrets or external-secrets)
apiVersion: v1
kind: Secret
metadata:
  name: provider-keys
type: Opaque
stringData:
  anthropic: ""
  openai: ""
  deepseek: ""
---
# kubernetes/ingress.yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: mimo-ingress
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
    nginx.ingress.kubernetes.io/ssl-redirect: "true"
spec:
  ingressClassName: nginx
  tls:
  - hosts:
    - mimo.example.com
    secretName: mimo-tls
  rules:
  - host: mimo.example.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: mimo-api
            port:
              name: http
```

---

## 2. CI/CD Pipeline

### 2.1 GitHub Actions

```yaml
# .github/workflows/ci.yml
name: Optimus CI/CD
on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - uses: pnpm/action-setup@v4
        with: { version: '9' }
      - run: pnpm install
      - run: pnpm lint

  build:
    runs-on: ubuntu-latest
    needs: lint
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - uses: pnpm/action-setup@v4
        with: { version: '9' }
      - run: pnpm install
      - run: pnpm build

  test:
    runs-on: ubuntu-latest
    needs: build
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - uses: pnpm/action-setup@v4
        with: { version: '9' }
      - run: pnpm install
      - run: pnpm build
      - run: pnpm test
      - name: Upload coverage
        uses: codecov/codecov-action@v4
        with:
          directory: ./coverage

  docker:
    runs-on: ubuntu-latest
    needs: test
    if: github.ref == 'refs/heads/main'
    steps:
      - uses: actions/checkout@v4
      - name: Build Docker image
        run: docker build -t Optimus/api:2.5 .
      - name: Tag and push
        run: |
          docker tag Optimus/api:2.5 ghcr.io/${{ github.repository }}/api:latest
          docker push ghcr.io/${{ github.repository }}/api:latest

  deploy:
    runs-on: ubuntu-latest
    needs: docker
    if: github.ref == 'refs/heads/main'
    environment: production
    steps:
      - uses: actions/checkout@v4
      - name: Deploy to Kubernetes
        run: |
          kubectl set image deployment/mimo-api api=ghcr.io/${{ github.repository }}/api:latest
          kubectl rollout status deployment/mimo-api
```

### 2.2 Dockerfile

```dockerfile
# Dockerfile — Optimus 3.0 Production
FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/*/package.json ./packages/
RUN pnpm install --frozen-lockfile --prod

FROM base AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages
RUN pnpm install --frozen-lockfile
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
RUN addgroup --system Optimus && adduser --system --ingroup Optimus Optimus

ENV NODE_ENV=production

COPY --from=deps --chown=Optimus:Optimus /app/node_modules ./node_modules
COPY --from=build --chown=Optimus:Optimus /app/packages ./packages
COPY --from=build --chown=Optimus:Optimus /app/package.json ./

USER Optimus
EXPOSE 3100
ENV PORT=3100

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3100/api/v1/health || exit 1

CMD ["node", "--import", "extensionless/register", "packages/api/dist/index.js"]
```

---

## 3. Monitoring & Observability

### 3.1 Prometheus Configuration

```yaml
# prometheus.yml
global:
  scrape_interval: 15s
  evaluation_interval: 15s

scrape_configs:
  - job_name: 'Optimus'
    static_configs:
      - targets: ['Optimus:9090']
    metrics_path: '/metrics'
    relabel_configs:
      - source_labels: [__address__]
        target_label: instance
        regex: '(.*):.*'
        replacement: 'mimo-$1'

  - job_name: 'postgres'
    static_configs:
      - targets: ['postgres-exporter:9187']

  - job_name: 'redis'
    static_configs:
      - targets: ['redis-exporter:9121']
```

### 3.2 Grafana Dashboard

```json
{
  "dashboard": {
    "title": "Optimus 3.0 Operations",
    "panels": [
      {
        "title": "System Health",
        "type": "stat",
        "targets": [{ "expr": "mimo_health_status" }]
      },
      {
        "title": "Requests per Minute",
        "type": "graph",
        "targets": [{ "expr": "rate(mimo_requests_total[1m])" }]
      },
      {
        "title": "LLM Cost per Provider",
        "type": "piechart",
        "targets": [{ "expr": "sum(mimo_cost_usd) by (provider)" }]
      },
      {
        "title": "Agent Success Rate",
        "type": "gauge",
        "unit": "percent",
        "targets": [{ "expr": "mimo_agent_success_rate" }]
      },
      {
        "title": "P99 Latency by Model",
        "type": "heatmap",
        "targets": [{ "expr": "histogram_quantile(0.99, sum(rate(mimo_llm_duration_seconds_bucket[5m])) by (le, model))" }]
      },
      {
        "title": "Active Agents",
        "type": "stat",
        "targets": [{ "expr": "mimo_active_agents" }]
      },
      {
        "title": "Memory Usage",
        "type": "graph",
        "targets": [{ "expr": "mimo_memory_usage_bytes / 1024 / 1024" }]
      },
      {
        "title": "Budget Utilization",
        "type": "gauge",
        "unit": "percent",
        "targets": [{ "expr": "mimo_budget_utilization_pct" }]
      }
    ]
  }
}
```

### 3.3 Logging Configuration

```yaml
# logstash.conf
input {
  http {
    port => 5044
    codec => json
  }
}

filter {
  if [type] == "Optimus" {
    json {
      source => "message"
    }
    date {
      match => ["timestamp", "ISO8601"]
    }
  }
}

output {
  elasticsearch {
    hosts => ["http://elasticsearch:9200"]
    index => "mimo-logs-%{+YYYY.MM.dd}"
  }
}
```

### 3.4 Alerting Rules

```yaml
# alerts.yml
groups:
  - name: mimo-alerts
    rules:
      - alert: HighErrorRate
        expr: rate(mimo_errors_total[5m]) > 0.1
        for: 2m
        labels: { severity: critical }
        annotations:
          summary: "Error rate > 10% for 2 minutes"

      - alert: HighLatency
        expr: histogram_quantile(0.99, rate(mimo_llm_duration_seconds_bucket[5m])) > 5
        for: 5m
        labels: { severity: warning }
        annotations:
          summary: "P99 latency > 5s for 5 minutes"

      - alert: BudgetExceeded
        expr: mimo_budget_utilization_pct > 100
        for: 1m
        labels: { severity: critical }
        annotations:
          summary: "Monthly budget exceeded"

      - alert: AgentDown
        expr: mimo_active_agents < 3
        for: 1m
        labels: { severity: critical }
        annotations:
          summary: "Less than 3 agents active"

      - alert: MemoryHigh
        expr: mimo_memory_usage_bytes / 1024 / 1024 > 1500
        for: 5m
        labels: { severity: warning }
        annotations:
          summary: "Memory usage > 1.5GB"

      - alert: QueueBacklog
        expr: mimo_queue_depth > 50
        for: 5m
        labels: { severity: warning }
        annotations:
          summary: "Task queue depth > 50"
```

---

## 4. Backup Strategy

### 4.1 Automated Backups

```bash
#!/bin/bash
# backup.sh — Daily brain and database backup

BACKUP_DIR=/backups/Optimus
DATE=$(date +%Y-%m-%d)
RETENTION_DAYS=30

# Create backup directory
mkdir -p $BACKUP_DIR/$DATE

# Backup brain state
tar -czf $BACKUP_DIR/$DATE/brain.tar.gz ~/.mimo/brain/

# Backup PostgreSQL
pg_dump -h postgres -U Optimus Optimus > $BACKUP_DIR/$DATE/database.sql

# Backup Redis (if using)
redis-cli -h redis SAVE
cp /data/redis/dump.rdb $BACKUP_DIR/$DATE/redis.rdb

# Compress database dump
gzip $BACKUP_DIR/$DATE/database.sql

# Clean old backups
find $BACKUP_DIR -type d -mtime +$RETENTION_DAYS -exec rm -rf {} \;

echo "Backup completed: $DATE"
```

### 4.2 Recovery Procedure

```bash
# Restore from latest backup
LATEST_BACKUP=$(ls -td /backups/Optimus/*/ | head -1)

# Stop Optimus
docker-compose down

# Restore brain
tar -xzf $LATEST_BACKUP/brain.tar.gz -C ~/

# Restore database
gunzip -c $LATEST_BACKUP/database.sql.gz | psql -h postgres -U Optimus -

# Restart Optimus
docker-compose up -d
```

---

## 5. Scaling Dimensions

| Dimension | Strategy | Implementation |
|-----------|----------|---------------|
| **More agents** | Horizontal scaling | More pods via HPA |
| **More users** | Connection pooling + rate limiting | Fastify rate-limit + Redis |
| **More memory** | Vector DB sharding | pgvector × Qdrant sharding |
| **More models** | Provider auto-detection | provider-detection.ts |
| **More channels** | CommunicationHub adapters | Event-driven, non-blocking |
| **More data** | Database partitioning | PostgreSQL time-based partitions |

---

## 6. Production Configuration

```bash
# .env.production
NODE_ENV=production
LOG_LEVEL=warn
LOG_FORMAT=json

# Server
PORT=3100
HOST=0.0.0.0
OPTIMUS_MASTER_KEY=<openssl rand -hex 32>

# Database
DATABASE_URL=postgresql://Optimus:${DB_PASSWORD}@${DB_HOST}:5432/Optimus
DATABASE_POOL_MIN=2
DATABASE_POOL_MAX=20
DATABASE_SSL=true

# Redis
REDIS_URL=redis://:${REDIS_PASSWORD}@${REDIS_HOST}:6379

# Brain persistence
BRAIN_DIR=/data/Optimus/brain
AUTO_SAVE_INTERVAL_MS=300000

# Rate limiting
RATE_LIMIT_MAX=100
RATE_LIMIT_WINDOW_MS=60000

# Security
SECURITY_RBAC_ENABLED=true
SECURITY_SANDBOX_ENABLED=true
SECURITY_AUDIT_LOG=true
SECURITY_APPROVAL_GATES=true
SECURITY_MAX_API_KEY_AGE_DAYS=90
```

---

*End of Deployment Stack — Optimus 3.0 v0.1.0-alpha*
