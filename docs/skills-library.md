# Optimus 3.0 — Skills Library

> **Version:** 0.1.0-alpha  
> **Total Skills:** 120+  
> **Categories:** 12 domains

---

## Skill Format

Every skill follows this structure:
```yaml
Name: <skill-name>
Category: <category>
Description: <one-line description>
Input: <input parameters>
Output: <output format>
Chain: <sequential | parallel | conditional>
Dependencies: <optional prerequisite skills>
Version: <semver>
```

---

## Category 1: Software Engineering (Skills 1-20)

### 1.1 Code Generation

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 1 | `code-generate` | Generate code from natural language specification | sequential |
| 2 | `code-refactor` | Refactor existing code with improvement suggestions | sequential |
| 3 | `code-optimize` | Optimize code for performance, memory, or readability | sequential |
| 4 | `code-format` | Format code according to project style guidelines | sequential |
| 5 | `code-minify` | Minify production code (JS, CSS, HTML) | sequential |
| 6 | `code-transpile` | Transpile between languages (TS→JS, JS→TS, etc.) | sequential |
| 7 | `code-migrate` | Migrate code from one framework/API to another | sequential |
| 8 | `code-snippet` | Generate reusable code snippets with documentation | sequential |
| 9 | `code-boilerplate` | Generate project boilerplate (init, scaffold, template) | sequential |
| 10 | `code-polyfill` | Generate polyfill/compatibility code | sequential |

### 1.2 Code Review

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 11 | `code-review-security` | Security-focused code review (OWASP Top 10) | sequential |
| 12 | `code-review-performance` | Performance-focused code review (bottlenecks, N+1, etc.) | sequential |
| 13 | `code-review-style` | Style-focused code review (linting, formatting, conventions) | sequential |
| 14 | `code-review-architecture` | Architecture-focused code review (patterns, coupling, cohesion) | sequential |
| 15 | `code-review-dependencies` | Dependency audit (outdated, vulnerable, unused) | sequential |

### 1.3 Testing

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 16 | `test-generate-unit` | Generate unit tests for functions and classes | sequential |
| 17 | `test-generate-integration` | Generate integration tests for API endpoints | sequential |
| 18 | `test-generate-e2e` | Generate end-to-end tests for user flows | sequential |
| 19 | `test-coverage-analyze` | Analyze test coverage and suggest improvements | sequential |
| 20 | `test-mutation` | Run mutation testing to validate test quality | parallel |

---

## Category 2: DevOps & Infrastructure (Skills 21-35)

### 2.1 Docker

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 21 | `dockerfile-generate` | Generate optimized Dockerfiles | sequential |
| 22 | `docker-compose-generate` | Generate docker-compose.yml for multi-service setups | sequential |
| 23 | `docker-optimize` | Optimize Docker images (multi-stage, layer caching) | sequential |
| 24 | `docker-security-scan` | Scan Docker images for vulnerabilities | sequential |

### 2.2 Kubernetes

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 25 | `k8s-deployment-generate` | Generate Kubernetes deployment manifests | sequential |
| 26 | `k8s-service-generate` | Generate Kubernetes service/ingress manifests | sequential |
| 27 | `k8s-configmap-generate` | Generate ConfigMap and Secret manifests | sequential |
| 28 | `k8s-hpa-generate` | Generate HorizontalPodAutoscaler manifests | sequential |
| 29 | `k8s-helm-generate` | Generate Helm chart structure and templates | sequential |

### 2.3 CI/CD

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 30 | `ci-github-actions` | Generate GitHub Actions workflow files | sequential |
| 31 | `ci-gitlab-ci` | Generate GitLab CI pipeline configuration | sequential |
| 32 | `ci-jenkins` | Generate Jenkins pipeline (Jenkinsfile) | sequential |
| 33 | `ci-release-automation` | Automate release process (versioning, changelog, publish) | sequential |
| 34 | `ci-deploy-pipeline` | Generate deployment pipeline with environment promotion | sequential |
| 35 | `ci-monitoring-setup` | Configure monitoring stack (Prometheus, Grafana, alerts) | sequential |

---

## Category 3: Cybersecurity (Skills 36-50)

### 3.1 Vulnerability Assessment

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 36 | `vuln-scan-dependencies` | Scan project dependencies for CVEs | sequential |
| 37 | `vuln-scan-code` | Static analysis for security vulnerabilities | sequential |
| 38 | `vuln-scan-infrastructure` | Scan infrastructure configs for security issues | sequential |
| 39 | `vuln-scan-secrets` | Detect hardcoded secrets in codebase | sequential |
| 40 | `vuln-priority-rank` | Rank vulnerabilities by severity and exploitability | sequential |

### 3.2 Threat Modeling

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 41 | `threat-model-stride` | Build STRIDE threat model for system architecture | sequential |
| 42 | `threat-model-linddun` | Build LINDDUN privacy threat model | sequential |
| 43 | `threat-model-attack-tree` | Generate attack tree for critical assets | sequential |
| 44 | `threat-model-risk-matrix` | Generate risk assessment matrix (impact × likelihood) | sequential |

### 3.3 Compliance

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 45 | `compliance-owasp` | Check code against OWASP Top 10 requirements | sequential |
| 46 | `compliance-pci-dss` | Check against PCI-DSS requirements | sequential |
| 47 | `compliance-gdpr` | Check against GDPR requirements | sequential |
| 48 | `compliance-soc2` | Check against SOC 2 requirements | sequential |
| 49 | `compliance-hipaa` | Check against HIPAA requirements | sequential |
| 50 | `compliance-report-generate` | Generate compliance report with findings and remediation | sequential |

---

## Category 4: Research & Analysis (Skills 51-65)

### 4.1 Information Gathering

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 51 | `web-search` | Search web for information on a topic | parallel |
| 52 | `web-scrape` | Extract structured data from web pages | sequential |
| 53 | `doc-fetch` | Fetch and parse technical documentation | sequential |
| 54 | `api-discover` | Discover and document API endpoints | sequential |
| 55 | `codebase-explore` | Explore and summarize large codebases | sequential |

### 4.2 Data Analysis

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 56 | `data-analyze` | Analyze structured data for patterns and insights | sequential |
| 57 | `data-visualize` | Generate data visualizations (charts, graphs) | sequential |
| 58 | `data-summarize` | Summarize large datasets into key findings | sequential |
| 59 | `data-compare` | Compare datasets and identify differences | sequential |
| 60 | `data-validate` | Validate data quality, completeness, and consistency | sequential |

### 4.3 Competitive Analysis

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 61 | `competitive-landscape` | Analyze competitive landscape for a product/feature | sequential |
| 62 | `market-trends` | Research market trends and emerging technologies | sequential |
| 63 | `swot-analyze` | Generate SWOT analysis for a project or organization | sequential |
| 64 | `tech-stack-compare` | Compare technology stacks with pros/cons | sequential |
| 65 | `vendor-evaluate` | Evaluate vendors/services against requirements | sequential |

---

## Category 5: Technical Writing (Skills 66-80)

### 5.1 Documentation

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 66 | `doc-readme` | Generate comprehensive README files | sequential |
| 67 | `doc-api` | Generate OpenAPI/Swagger documentation | sequential |
| 68 | `doc-architecture` | Generate architecture documentation with diagrams | sequential |
| 69 | `doc-user-guide` | Generate user-facing documentation and guides | sequential |
| 70 | `doc-changelog` | Generate changelog from git history | sequential |
| 71 | `doc-adr` | Generate Architecture Decision Records | sequential |
| 72 | `doc-comment-code` | Add/improve inline code documentation | sequential |

### 5.2 Content Creation

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 73 | `content-blog` | Write technical blog posts and articles | sequential |
| 74 | `content-tutorial` | Create step-by-step tutorials with examples | sequential |
| 75 | `content-release-notes` | Generate release notes from git history | sequential |
| 76 | `content-press-release` | Write press releases for product launches | sequential |
| 77 | `content-whitepaper` | Write technical whitepapers for architecture/designs | sequential |

### 5.3 Translation & Localization

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 78 | `translate-code-comments` | Translate code comments to another language | sequential |
| 79 | `translate-docs` | Translate documentation to another language | sequential |
| 80 | `i18n-scan` | Scan codebase for i18n readiness and missing translations | sequential |

---

## Category 6: Database & Storage (Skills 81-90)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 81 | `db-schema-design` | Design database schema from requirements | sequential |
| 82 | `db-query-optimize` | Optimize database queries (EXPLAIN, indexing) | sequential |
| 83 | `db-migration-generate` | Generate database migration scripts | sequential |
| 84 | `db-seed-generate` | Generate database seed data | sequential |
| 85 | `db-index-analyze` | Analyze and recommend database indexes | sequential |
| 86 | `db-norm-analyze` | Analyze normalization and suggest improvements | sequential |
| 87 | `db-sql-generate` | Generate SQL queries from natural language | sequential |
| 88 | `db-nosql-schema` | Design NoSQL schema (MongoDB, DynamoDB) | sequential |
| 89 | `db-backup-plan` | Design database backup and recovery strategy | sequential |
| 90 | `db-sharding-design` | Design sharding strategy for horizontal scaling | sequential |

---

## Category 7: Performance Optimization (Skills 91-100)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 91 | `perf-profile-code` | Profile code execution and identify bottlenecks | sequential |
| 92 | `perf-profile-memory` | Profile memory usage and detect leaks | sequential |
| 93 | `perf-profile-network` | Profile network requests and latency | sequential |
| 94 | `perf-cache-strategy` | Design caching strategy (CDN, Redis, HTTP) | sequential |
| 95 | `perf-lazy-load` | Implement lazy loading for assets and data | sequential |
| 96 | `perf-bundle-analyze` | Analyze and optimize bundle size | sequential |
| 97 | `perf-render-optimize` | Optimize rendering performance (React, DOM) | sequential |
| 98 | `perf-api-optimize` | Optimize API response times and payload sizes | sequential |
| 99 | `perf-db-optimize` | Optimize database performance (queries, indexes, connection pools) | sequential |
| 100 | `perf-benchmark` | Create and run benchmarks for performance comparison | sequential |

---

## Category 8: Automation & Scripting (Skills 101-110)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 101 | `script-bash` | Generate bash shell scripts for automation | sequential |
| 102 | `script-python` | Generate Python automation scripts | sequential |
| 103 | `script-node` | Generate Node.js automation scripts | sequential |
| 104 | `script-cron` | Generate cron job configurations | sequential |
| 105 | `script-webhook` | Generate webhook handler scripts | sequential |
| 106 | `script-file-watcher` | Generate file watcher and processor scripts | sequential |
| 107 | `script-data-pipeline` | Generate ETL data pipeline scripts | sequential |
| 108 | `script-backup` | Generate backup automation scripts | sequential |
| 109 | `script-health-check` | Generate health check and monitoring scripts | sequential |
| 110 | `script-notification` | Generate notification and alert scripts | sequential |

---

## Category 9: Architecture & Design (Skills 111-120)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 111 | `arch-microservices` | Design microservice architecture and boundaries | sequential |
| 112 | `arch-event-driven` | Design event-driven architecture with event catalog | sequential |
| 113 | `arch-api-design` | Design RESTful/GraphQL API architecture | sequential |
| 114 | `arch-database` | Design database architecture (relational, NoSQL, polyglot) | sequential |
| 115 | `arch-security` | Design security architecture (auth, encryption, network seg) | sequential |
| 116 | `arch-cloud` | Design cloud architecture (AWS, GCP, Azure) | sequential |
| 117 | `arch-patterns` | Recommend and document design patterns | sequential |
| 118 | `arch-migration` | Plan architecture migration strategy | sequential |
| 119 | `arch-scalability` | Design scalability strategy (horizontal, vertical, caching) | sequential |
| 120 | `arch-diagram` | Generate architecture diagrams (Mermaid, PlantUML) | sequential |

---

## Category 10: Reverse Engineering (Skills 121-125)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 121 | `re-package-analyze` | Analyze package structure and dependencies | sequential |
| 122 | `re-protocol-analyze` | Analyze network protocol payloads and patterns | sequential |
| 123 | `re-dependency-graph` | Extract and visualize dependency graphs from code | sequential |
| 124 | `re-api-reconstruct` | Reconstruct API surface from code or traffic | sequential |
| 125 | `re-data-model-extract` | Extract data models from database schemas or code | sequential |

---

## Category 11: AI/ML Engineering (Skills 126-130)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 126 | `ml-prompt-optimize` | Optimize LLM prompts for better responses | sequential |
| 127 | `ml-embedding-generate` | Generate embeddings for text/code datasets | sequential |
| 128 | `ml-rag-pipeline` | Design and implement RAG pipeline | sequential |
| 129 | `ml-model-evaluate` | Evaluate LLM model performance for specific tasks | sequential |
| 130 | `ml-fine-tune-prep` | Prepare dataset and configuration for fine-tuning | sequential |

---

## Category 12: Project Management (Skills 131-135)

| # | Skill Name | Description | Chain |
|---|-----------|-------------|-------|
| 131 | `pm-spec-generate` | Generate technical specifications from requirements | sequential |
| 132 | `pm-ticket-create` | Create structured tickets from task descriptions | sequential |
| 133 | `pm-sprint-plan` | Plan sprint with task sizing and dependencies | sequential |
| 134 | `pm-progress-report` | Generate progress reports with metrics | sequential |
| 135 | `pm-postmortem` | Generate incident postmortem documents | sequential |

---

## Skill Execution Patterns

### Sequential Chain
```
Input → Skill A → Skill B → Skill C → Output
```
Context flows through each step. Each skill receives the output of the previous.

### Parallel Chain
```
        → Skill A →
Input → → Skill B → → Merge → Output
        → Skill C →
```
All skills execute simultaneously. Results are merged at the end.

### Conditional Chain
```
Input → Condition → if A → Skill A → Output
                    if B → Skill B → Output
```
A condition determines which branch to execute.

### Loop Chain
```
Input → Skill → Condition → (loop back if not met) → Output
```
Repeats until a condition is met or max iterations reached.

---

## Skill Registration Example

```typescript
import { SkillRegistry, SkillExecutor } from '@optimus/skills-engine';

const registry = new SkillRegistry();

// Register a sequential chain skill
registry.register({
  name: 'code-review-security',
  version: '1.0.0',
  category: 'code-review',
  description: 'Security-focused code review',
  chain: 'sequential',
  steps: [
    { skill: 'vuln-scan-code', input: 'code', output: 'vulnerabilities' },
    { skill: 'vuln-priority-rank', input: 'vulnerabilities', output: 'ranked' },
    { skill: 'compliance-owasp', input: 'code', output: 'compliance' },
    { skill: 'doc-report-generate', input: ['ranked', 'compliance'], output: 'report' },
  ],
  dependencies: ['vuln-scan-code', 'vuln-priority-rank', 'compliance-owasp'],
  input: { code: 'string' },
  output: { report: 'object' },
});

// Execute the skill
const executor = new SkillExecutor(registry, eventBus);
const result = await executor.execute('code-review-security', {
  code: sourceCode,
});
```

---

*End of Skills Library — 135 skills across 12 categories*
