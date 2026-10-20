# Optimus 3.0 — Workflow Library

> **Version:** 0.1.0-alpha  
> **Total Workflows:** 25+ reusable DAG-based workflows

---

## Workflow Structure

Every workflow follows this DAG structure:
```yaml
Name: <workflow-name>
Description: <purpose>
Category: <domain>
Version: <semver>
Nodes:                  # Task nodes in the DAG
  - id: <node-id>
    name: <display-name>
    type: task | skill | sub-workflow
    ref: <task-type | skill-name | workflow-name>
    config: { ... }
Edges:                  # Directed dependency edges
  - from: <source-node-id>
    to: <target-node-id>
    condition: <optional-condition>
Config:                 # Workflow-level configuration
  timeout: <ms>
  maxRetries: <number>
  errorHandling: stop | skip | retry
```

---

## Category 1: Software Engineering Workflows (1-8)

### 1.1 Feature Implementation

```yaml
Name: feature-implementation
Description: Complete feature lifecycle from spec to deployment
Category: engineering
Version: 1.0.0
Nodes:
  - id: analyze
    name: Requirements Analysis
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: design
    name: Architecture Design
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: implement
    name: Implementation
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: test-unit
    name: Unit Tests
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: test-integration
    name: Integration Tests
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: review
    name: Code Review
    type: task
    config: { requiredCapabilities: ["code-review", "quality-check"] }
  - id: document
    name: Documentation
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
  - id: deploy
    name: Deploy
    type: task
    config: { requiredCapabilities: ["code-generation"] }
Edges:
  - from: analyze, to: design
  - from: design, to: implement
  - from: implement, to: test-unit
  - from: implement, to: test-integration
  - from: test-unit, to: review
  - from: test-integration, to: review
  - from: implement, to: document
  - from: review, to: deploy
Config: { timeout: 300000, maxRetries: 2 }
```

### 1.2 Bug Fix

```yaml
Name: bug-fix
Description: Triage, reproduce, fix, and verify a bug
Category: engineering
Version: 1.0.0
Nodes:
  - id: reproduce
    name: Reproduce Bug
    type: task
    config: { requiredCapabilities: ["testing", "code-review"] }
  - id: root-cause
    name: Root Cause Analysis
    type: task
    config: { requiredCapabilities: ["code-review", "architecture-design"] }
  - id: implement-fix
    name: Implement Fix
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: verify-fix
    name: Verify Fix
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: regression-test
    name: Regression Tests
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: deploy-hotfix
    name: Deploy Hotfix
    type: task
    config: { requiredCapabilities: ["code-generation"] }
Edges:
  - from: reproduce, to: root-cause
  - from: root-cause, to: implement-fix
  - from: implement-fix, to: verify-fix
  - from: implement-fix, to: regression-test
  - from: verify-fix, to: deploy-hotfix
  - from: regression-test, to: deploy-hotfix
Config: { timeout: 120000, maxRetries: 1 }
```

### 1.3 Code Refactoring

```yaml
Name: code-refactoring
Description: Refactor code while maintaining functionality
Category: engineering
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Codebase
    type: task
    config: { requiredCapabilities: ["code-review", "architecture-design"] }
  - id: plan
    name: Refactoring Plan
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: implement
    name: Refactor
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: test
    name: Test Refactoring
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: verify
    name: Verify No Regressions
    type: task
    config: { requiredCapabilities: ["quality-check"] }
Edges:
  - from: analyze, to: plan
  - from: plan, to: implement
  - from: implement, to: test
  - from: test, to: verify
Config: { timeout: 180000, maxRetries: 1 }
```

### 1.4 API Design & Implementation

```yaml
Name: api-development
Description: Design, implement, and document a REST API
Category: engineering
Version: 1.0.0
Nodes:
  - id: design
    name: API Design
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: schema
    name: Data Schema Design
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: implement
    name: API Implementation
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: auth
    name: Auth & Security
    type: task
    config: { requiredCapabilities: ["security-scan"] }
  - id: test
    name: API Tests
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: docs
    name: API Documentation
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
Edges:
  - from: design, to: schema
  - from: schema, to: implement
  - from: design, to: auth
  - from: implement, to: test
  - from: auth, to: test
  - from: implement, to: docs
Config: { timeout: 240000, maxRetries: 2 }
```

### 1.5 Database Migration

```yaml
Name: database-migration
Description: Plan, implement, and verify database schema changes
Category: engineering
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Schema
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: design
    name: Design Migration
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: generate
    name: Generate Migration Script
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: review
    name: Review Migration
    type: task
    config: { requiredCapabilities: ["code-review", "quality-check"] }
  - id: test
    name: Test Migration
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: rollback
    name: Create Rollback Plan
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
Edges:
  - from: analyze, to: design
  - from: design, to: generate
  - from: generate, to: review
  - from: generate, to: test
  - from: review, to: rollback
Config: { timeout: 180000, maxRetries: 1 }
```

### 1.6 Performance Optimization

```yaml
Name: performance-optimization
Description: Profile, identify bottlenecks, optimize, and verify
Category: engineering
Version: 1.0.0
Nodes:
  - id: profile
    name: Profile System
    type: task
    config: { requiredCapabilities: ["bottleneck-analysis"] }
  - id: identify
    name: Identify Bottlenecks
    type: task
    config: { requiredCapabilities: ["bottleneck-analysis"] }
  - id: optimize
    name: Implement Optimizations
    type: task
    config: { requiredCapabilities: ["code-generation", "bottleneck-analysis"] }
  - id: benchmark
    name: Benchmark Results
    type: task
    config: { requiredCapabilities: ["bottleneck-analysis"] }
  - id: verify
    name: Verify Correctness
    type: task
    config: { requiredCapabilities: ["testing"] }
Edges:
  - from: profile, to: identify
  - from: identify, to: optimize
  - from: optimize, to: benchmark
  - from: optimize, to: verify
Config: { timeout: 240000, maxRetries: 2 }
```

### 1.7 Dependency Update

```yaml
Name: dependency-update
Description: Audit, update, and verify dependencies
Category: engineering
Version: 1.0.0
Nodes:
  - id: audit
    name: Dependency Audit
    type: task
    config: { requiredCapabilities: ["security-scan", "code-review"] }
  - id: plan
    name: Update Plan
    type: task
    config: { requiredCapabilities: ["code-review"] }
  - id: update
    name: Apply Updates
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: test
    name: Run Tests
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: verify
    name: Verify No Regressions
    type: task
    config: { requiredCapabilities: ["quality-check"] }
Edges:
  - from: audit, to: plan
  - from: plan, to: update
  - from: update, to: test
  - from: test, to: verify
Config: { timeout: 120000, maxRetries: 2 }
```

### 1.8 CI/CD Pipeline Setup

```yaml
Name: cicd-setup
Description: Generate and verify CI/CD pipeline configuration
Category: engineering
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Project
    type: task
    config: { requiredCapabilities: ["code-review"] }
  - id: generate
    name: Generate Pipeline
    type: skill
    config: { ref: "ci-github-actions" }
  - id: security-scan
    name: Security Scan Config
    type: task
    config: { requiredCapabilities: ["security-scan"] }
  - id: test
    name: Validate Pipeline
    type: task
    config: { requiredCapabilities: ["testing"] }
Edges:
  - from: analyze, to: generate
  - from: generate, to: security-scan
  - from: security-scan, to: test
Config: { timeout: 120000, maxRetries: 1 }
```

---

## Category 2: Security Workflows (9-13)

### 2.1 Security Audit

```yaml
Name: security-audit
Description: Comprehensive security audit of a codebase or system
Category: security
Version: 1.0.0
Nodes:
  - id: scope
    name: Define Scope
    type: task
    config: { requiredCapabilities: ["security-scan", "threat-modeling"] }
  - id: vuln-scan
    name: Vulnerability Scan
    type: skill
    config: { ref: "vuln-scan-code", parallel: true }
  - id: dep-scan
    name: Dependency Scan
    type: skill
    config: { ref: "vuln-scan-dependencies", parallel: true }
  - id: secret-scan
    name: Secret Detection
    type: skill
    config: { ref: "vuln-scan-secrets", parallel: true }
  - id: threat-model
    name: Threat Modeling
    type: skill
    config: { ref: "threat-model-stride" }
  - id: compliance
    name: Compliance Check
    type: skill
    config: { ref: "compliance-owasp" }
  - id: report
    name: Generate Report
    type: task
    config: { requiredCapabilities: ["security-scan", "api-documentation"] }
Edges:
  - from: scope, to: vuln-scan
  - from: scope, to: dep-scan
  - from: scope, to: secret-scan
  - from: vuln-scan, to: threat-model
  - from: dep-scan, to: threat-model
  - from: secret-scan, to: threat-model
  - from: threat-model, to: compliance
  - from: compliance, to: report
Config: { timeout: 300000, maxRetries: 2 }
```

### 2.2 Incident Response

```yaml
Name: incident-response
Description: Triage, analyze, contain, and remediate security incidents
Category: security
Version: 1.0.0
Nodes:
  - id: triage
    name: Initial Triage
    type: task
    config: { requiredCapabilities: ["security-scan", "threat-modeling"] }
  - id: analyze
    name: Deep Analysis
    type: task
    config: { requiredCapabilities: ["security-scan", "code-review"] }
  - id: contain
    name: Containment
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: remediate
    name: Remediation
    type: task
    config: { requiredCapabilities: ["code-generation", "security-scan"] }
  - id: verify
    name: Verify Remediation
    type: task
    config: { requiredCapabilities: ["security-scan", "testing"] }
  - id: postmortem
    name: Postmortem
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
Edges:
  - from: triage, to: analyze
  - from: analyze, to: contain
  - from: contain, to: remediate
  - from: remediate, to: verify
  - from: verify, to: postmortem
Config: { timeout: 600000, maxRetries: 1 }
```

### 2.3 Compliance Audit

```yaml
Name: compliance-audit
Description: Full compliance audit against regulatory frameworks
Category: security
Version: 1.0.0
Nodes:
  - id: scope
    name: Define Compliance Scope
    type: task
    config: { requiredCapabilities: ["threat-modeling"] }
  - id: scan-pci
    name: PCI-DSS Check
    type: skill
    config: { ref: "compliance-pci-dss" }
  - id: scan-gdpr
    name: GDPR Check
    type: skill
    config: { ref: "compliance-gdpr", parallel: true }
  - id: scan-soc2
    name: SOC 2 Check
    type: skill
    config: { ref: "compliance-soc2", parallel: true }
  - id: assess
    name: Risk Assessment
    type: task
    config: { requiredCapabilities: ["threat-modeling"] }
  - id: report
    name: Compliance Report
    type: skill
    config: { ref: "compliance-report-generate" }
Edges:
  - from: scope, to: scan-pci
  - from: scope, to: scan-gdpr
  - from: scope, to: scan-soc2
  - from: scan-pci, to: assess
  - from: scan-gdpr, to: assess
  - from: scan-soc2, to: assess
  - from: assess, to: report
Config: { timeout: 300000, maxRetries: 2 }
```

---

## Category 3: Research Workflows (14-17)

### 3.1 Technology Research

```yaml
Name: technology-research
Description: Research and evaluate a technology or tool
Category: research
Version: 1.0.0
Nodes:
  - id: define
    name: Define Research Scope
    type: task
    config: { requiredCapabilities: ["data-analysis"] }
  - id: gather
    name: Information Gathering
    type: skill
    config: { ref: "web-search", parallel: true }
  - id: docs
    name: Documentation Review
    type: skill
    config: { ref: "doc-fetch", parallel: true }
  - id: analyze
    name: Analyze Findings
    type: task
    config: { requiredCapabilities: ["data-analysis"] }
  - id: compare
    name: Comparative Analysis
    type: skill
    config: { ref: "tech-stack-compare" }
  - id: recommend
    name: Recommendation
    type: task
    config: { requiredCapabilities: ["data-analysis", "api-documentation"] }
Edges:
  - from: define, to: gather
  - from: define, to: docs
  - from: gather, to: analyze
  - from: docs, to: analyze
  - from: analyze, to: compare
  - from: compare, to: recommend
Config: { timeout: 240000, maxRetries: 1 }
```

### 3.2 Competitive Analysis

```yaml
Name: competitive-analysis
Description: Analyze competitors in a market space
Category: research
Version: 1.0.0
Nodes:
  - id: define
    name: Define Competitive Landscape
    type: task
    config: { requiredCapabilities: ["data-analysis"] }
  - id: research
    name: Competitor Research
    type: skill
    config: { ref: "competitive-landscape", parallel: true }
  - id: trends
    name: Market Trends
    type: skill
    config: { ref: "market-trends", parallel: true }
  - id: swot
    name: SWOT Analysis
    type: skill
    config: { ref: "swot-analyze" }
  - id: report
    name: Generate Report
    type: task
    config: { requiredCapabilities: ["api-documentation", "data-analysis"] }
Edges:
  - from: define, to: research
  - from: define, to: trends
  - from: research, to: swot
  - from: trends, to: swot
  - from: swot, to: report
Config: { timeout: 180000, maxRetries: 1 }
```

### 3.3 Codebase Exploration

```yaml
Name: codebase-exploration
Description: Explore, analyze, and document an unfamiliar codebase
Category: research
Version: 1.0.0
Nodes:
  - id: structure
    name: Analyze Structure
    type: task
    config: { requiredCapabilities: ["code-review", "architecture-design"] }
  - id: dependencies
    name: Dependency Analysis
    type: task
    config: { requiredCapabilities: ["code-review"] }
  - id: data-flow
    name: Data Flow Analysis
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: patterns
    name: Pattern Detection
    type: task
    config: { requiredCapabilities: ["code-review", "architecture-design"] }
  - id: document
    name: Documentation
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
Edges:
  - from: structure, to: dependencies
  - from: dependencies, to: data-flow
  - from: data-flow, to: patterns
  - from: patterns, to: document
Config: { timeout: 180000, maxRetries: 1 }
```

---

## Category 4: Documentation Workflows (18-21)

### 4.1 API Documentation

```yaml
Name: api-documentation
Description: Generate comprehensive API documentation
Category: documentation
Version: 1.0.0
Nodes:
  - id: analyze-api
    name: Analyze API Surface
    type: task
    config: { requiredCapabilities: ["api-documentation", "code-review"] }
  - id: generate-ref
    name: Generate Reference Docs
    type: skill
    config: { ref: "doc-api" }
  - id: generate-guide
    name: Generate User Guide
    type: skill
    config: { ref: "doc-user-guide", parallel: true }
  - id: examples
    name: Add Examples
    type: task
    config: { requiredCapabilities: ["code-generation", "api-documentation"] }
  - id: review
    name: Review Documentation
    type: task
    config: { requiredCapabilities: ["api-documentation", "quality-check"] }
Edges:
  - from: analyze-api, to: generate-ref
  - from: analyze-api, to: generate-guide
  - from: generate-ref, to: examples
  - from: generate-guide, to: examples
  - from: examples, to: review
Config: { timeout: 180000, maxRetries: 2 }
```

### 4.2 README Generation

```yaml
Name: readme-generation
Description: Generate comprehensive README for a project
Category: documentation
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Project
    type: task
    config: { requiredCapabilities: ["code-review", "api-documentation"] }
  - id: structure
    name: Structure README
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
  - id: generate
    name: Generate Content
    type: skill
    config: { ref: "doc-readme" }
  - id: verify
    name: Verify Accuracy
    type: task
    config: { requiredCapabilities: ["quality-check"] }
Edges:
  - from: analyze, to: structure
  - from: structure, to: generate
  - from: generate, to: verify
Config: { timeout: 120000, maxRetries: 1 }
```

### 4.3 Architecture Documentation

```yaml
Name: architecture-documentation
Description: Document system architecture with diagrams
Category: documentation
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Architecture
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: components
    name: Document Components
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
  - id: diagrams
    name: Generate Diagrams
    type: skill
    config: { ref: "arch-diagram" }
  - id: adr
    name: Document ADRs
    type: skill
    config: { ref: "doc-adr", parallel: true }
  - id: data-flow
    name: Document Data Flow
    type: task
    config: { requiredCapabilities: ["api-documentation", "architecture-design"] }
Edges:
  - from: analyze, to: components
  - from: components, to: diagrams
  - from: components, to: adr
  - from: diagrams, to: data-flow
  - from: adr, to: data-flow
Config: { timeout: 240000, maxRetries: 2 }
```

---

## Category 5: DevOps Workflows (22-25)

### 5.1 Infrastructure Setup

```yaml
Name: infrastructure-setup
Description: Set up cloud infrastructure with IaC
Category: devops
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Requirements
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: design
    name: Design Infrastructure
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: generate-iac
    name: Generate IaC
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: security
    name: Security Review
    type: task
    config: { requiredCapabilities: ["security-scan"] }
  - id: cost
    name: Cost Estimation
    type: task
    config: { requiredCapabilities: ["data-analysis"] }
  - id: validate
    name: Validate Config
    type: task
    config: { requiredCapabilities: ["testing"] }
Edges:
  - from: analyze, to: design
  - from: design, to: generate-iac
  - from: generate-iac, to: security
  - from: generate-iac, to: cost
  - from: security, to: validate
  - from: cost, to: validate
Config: { timeout: 300000, maxRetries: 2 }
```

### 5.2 Docker Optimization

```yaml
Name: docker-optimization
Description: Analyze and optimize Docker images
Category: devops
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Dockerfile
    type: task
    config: { requiredCapabilities: ["code-review"] }
  - id: optimize
    name: Optimize Image
    type: skill
    config: { ref: "docker-optimize" }
  - id: scan
    name: Security Scan
    type: skill
    config: { ref: "docker-security-scan", parallel: true }
  - id: benchmark
    name: Benchmark Size/Speed
    type: task
    config: { requiredCapabilities: ["bottleneck-analysis"] }
  - id: document
    name: Document Changes
    type: task
    config: { requiredCapabilities: ["api-documentation"] }
Edges:
  - from: analyze, to: optimize
  - from: optimize, to: scan
  - from: optimize, to: benchmark
  - from: scan, to: document
  - from: benchmark, to: document
Config: { timeout: 180000, maxRetries: 1 }
```

### 5.3 Monitoring Setup

```yaml
Name: monitoring-setup
Description: Set up monitoring, logging, and alerting
Category: devops
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze Stack
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: metrics
    name: Define Metrics
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: configure
    name: Configure Monitoring
    type: skill
    config: { ref: "ci-monitoring-setup" }
  - id: dashboards
    name: Create Dashboards
    type: task
    config: { requiredCapabilities: ["code-generation"] }
  - id: alerts
    name: Configure Alerts
    type: task
    config: { requiredCapabilities: ["code-generation", "bottleneck-analysis"] }
  - id: verify
    name: Verify Setup
    type: task
    config: { requiredCapabilities: ["testing"] }
Edges:
  - from: analyze, to: metrics
  - from: metrics, to: configure
  - from: configure, to: dashboards
  - from: configure, to: alerts
  - from: dashboards, to: verify
  - from: alerts, to: verify
Config: { timeout: 240000, maxRetries: 2 }
```

### 5.4 Kubernetes Deployment

```yaml
Name: kubernetes-deployment
Description: Create and validate Kubernetes deployment manifests
Category: devops
Version: 1.0.0
Nodes:
  - id: analyze
    name: Analyze App Requirements
    type: task
    config: { requiredCapabilities: ["architecture-design"] }
  - id: generate
    name: Generate Manifests
    type: sub-workflow
    config: {
      ref: "cicd-setup",
      nodes: [
        { name: "Deployment", skill: "k8s-deployment-generate" },
        { name: "Service", skill: "k8s-service-generate" },
        { name: "ConfigMap", skill: "k8s-configmap-generate" },
        { name: "HPA", skill: "k8s-hpa-generate" }
      ]
    }
  - id: security
    name: Security Review
    type: task
    config: { requiredCapabilities: ["security-scan"] }
  - id: test
    name: Dry Run Validation
    type: task
    config: { requiredCapabilities: ["testing"] }
  - id: document
    name: Deploy Docs
    type: skill
    config: { ref: "doc-architecture" }
Edges:
  - from: analyze, to: generate
  - from: generate, to: security
  - from: security, to: test
  - from: test, to: document
Config: { timeout: 240000, maxRetries: 2 }
```

---

## Workflow Execution

Workflows are executed by the `WorkflowExecutor`:

```typescript
import { DAG, WorkflowExecutor } from '@optimus/workflow-engine';
import { loadWorkflow } from './workflow-loader.js';

// Load a workflow definition
const workflowDef = loadWorkflow('feature-implementation');

// Build DAG from workflow definition
const dag = new DAG();
for (const node of workflowDef.nodes) {
  dag.addNode(node.id, node);
}
for (const edge of workflowDef.edges) {
  dag.addEdge(edge.from, edge.to, edge.condition);
}

// Execute
const executor = new WorkflowExecutor(dag);
const result = await executor.execute({
  feature: 'user-authentication',
  priority: 'high',
});
```

---

*End of Workflow Library — 25 workflows across 5 categories*
