{{/* Base name — the chart name unless overridden. */}}
{{- define "optimus.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Release-scoped full name. With `helm install optimus` this yields "optimus". */}}
{{- define "optimus.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- default .Release.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "optimus.namespace" -}}
{{- default .Release.Namespace .Values.namespaceOverride -}}
{{- end -}}

{{- define "optimus.labels" -}}
app.kubernetes.io/part-of: optimus
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- with .Values.commonLabels }}
{{ toYaml . }}
{{- end }}
{{- end -}}

{{/* Name of the Secret holding credentials (existing or chart-managed). */}}
{{- define "optimus.secretName" -}}
{{- default (printf "%s-secrets" (include "optimus.fullname" .)) .Values.secrets.existingSecret -}}
{{- end -}}

{{/*
Redis Sentinel endpoint list. Uses config.redis.sentinels when set, otherwise
derives one `host:26379` per Redis pod from the headless Service.
*/}}
{{- define "optimus.redis.sentinels" -}}
{{- if .Values.config.redis.sentinels -}}
{{- .Values.config.redis.sentinels -}}
{{- else -}}
{{- $fn := include "optimus.fullname" . -}}
{{- $ns := include "optimus.namespace" . -}}
{{- $parts := list -}}
{{- range $i := until (int .Values.redis.replicas) -}}
{{- $parts = append $parts (printf "%s-redis-%d.%s-redis-headless.%s.svc.cluster.local:26379" $fn $i $fn $ns) -}}
{{- end -}}
{{- join "," $parts -}}
{{- end -}}
{{- end -}}

{{/* Redis single-node fallback URL (bootstrap master is pod-0). */}}
{{- define "optimus.redis.url" -}}
{{- if .Values.config.redisFallbackUrl -}}
{{- .Values.config.redisFallbackUrl -}}
{{- else -}}
{{- printf "redis://%s-redis-0.%s-redis-headless.%s.svc.cluster.local:6379" (include "optimus.fullname" .) (include "optimus.fullname" .) (include "optimus.namespace" .) -}}
{{- end -}}
{{- end -}}

{{/* Kafka broker list, one entry per broker pod. */}}
{{- define "optimus.kafka.brokers" -}}
{{- if .Values.config.kafka.brokers -}}
{{- .Values.config.kafka.brokers -}}
{{- else -}}
{{- $fn := include "optimus.fullname" . -}}
{{- $ns := include "optimus.namespace" . -}}
{{- $parts := list -}}
{{- range $i := until (int .Values.kafka.replicas) -}}
{{- $parts = append $parts (printf "%s-kafka-%d.%s-kafka-headless.%s.svc.cluster.local:9092" $fn $i $fn $ns) -}}
{{- end -}}
{{- join "," $parts -}}
{{- end -}}
{{- end -}}
