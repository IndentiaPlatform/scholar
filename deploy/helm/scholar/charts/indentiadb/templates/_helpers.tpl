{{- define "indentiadb.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "indentiadb.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- tpl .Values.fullnameOverride . | trunc 52 | trimSuffix "-" -}}
{{- else if contains (include "indentiadb.name" .) .Release.Name -}}
{{- .Release.Name | trunc 52 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name (include "indentiadb.name" .) | trunc 52 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "indentiadb.selectorLabels" -}}
app.kubernetes.io/name: {{ include "indentiadb.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "indentiadb.labels" -}}
{{ include "indentiadb.selectorLabels" . }}
app.kubernetes.io/version: {{ .Values.image.tag | default .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- end -}}

{{- define "indentiadb.image" -}}
{{- with ((.Values.global).imageRegistry | default .Values.image.registry) }}{{ . }}/{{ end -}}
{{- if .Values.image.digest -}}
{{- printf "%s@%s" .Values.image.repository .Values.image.digest -}}
{{- else -}}
{{- /* 0.0.0 is the chart in the repository; a published chart names its release. */ -}}
{{- $tag := .Values.image.tag | default (ternary "" .Chart.AppVersion (eq .Chart.AppVersion "0.0.0")) | toString -}}
{{- printf "%s:%s" .Values.image.repository (required "set image.tag to a version of IndentiaDB Community" $tag) -}}
{{- end -}}
{{- end -}}

{{- define "indentiadb.tokenSecret" -}}
{{- if .Values.auth.existingTokenSecret -}}
{{- tpl .Values.auth.existingTokenSecret . -}}
{{- else -}}
{{- printf "%s-tokens" (include "indentiadb.fullname" .) -}}
{{- end -}}
{{- end -}}

{{/* OpenShift assigns fsGroup itself and refuses a fixed one. */}}
{{- define "indentiadb.podSecurityContext" -}}
{{- if .Capabilities.APIVersions.Has "security.openshift.io/v1" -}}
{{- toYaml (omit .Values.podSecurityContext "fsGroup" "fsGroupChangePolicy" "runAsUser" "runAsGroup") -}}
{{- else -}}
{{- toYaml .Values.podSecurityContext -}}
{{- end -}}
{{- end -}}

{{- define "indentiadb.oidcCa" -}}
{{- if .Values.auth.oidc.enabled }}{{ tpl (.Values.auth.oidc.caConfigMap | default "") . }}{{ end -}}
{{- end -}}

{{/* TOML strings and lists have the same notation as JSON. */}}
{{- define "indentiadb.securityToml" -}}
{{- $a := .Values.auth -}}
[authentication]
enabled = true
allow_anonymous = false
{{- range $a.serviceTokens }}

[[authentication.service_tokens]]
enabled = true
subject = {{ required "auth.serviceTokens[].subject is required" .subject | quote }}
token_file = {{ printf "/etc/indentiadb/tokens/%s" (required "auth.serviceTokens[].name is required" .name) | quote }}
roles = {{ .roles | toJson }}
tenant = {{ .tenant | default "default" | quote }}
{{- end }}
{{- with $a.oidc }}
{{- if .enabled }}

[authentication.oidc]
enabled = true
issuer_url = {{ required "auth.oidc.issuer is required" .issuer | quote }}
{{- if .jwksUrl }}
jwks_url = {{ .jwksUrl | quote }}
{{- end }}
allow_insecure_cluster_http = {{ .allowInsecureClusterHttp }}
{{- if include "indentiadb.oidcCa" $ }}
ca_certificate_file = "/etc/indentiadb/oidc-ca/ca.crt"
{{- end }}
client_id = {{ required "auth.oidc.clientId is required" .clientId | quote }}
audience = {{ .audience | default .clientId | quote }}
tenant_claim = {{ .tenantClaim | quote }}
roles_claim = {{ .rolesClaim | quote }}

[authentication.oidc.role_mapping]
{{- range $k, $v := .roleMapping }}
{{ $k | quote }} = {{ $v | quote }}
{{- end }}
{{- end }}
{{- end }}

[authorization]
default_permission = {{ $a.defaultPermission | quote }}
anonymous_permission = "none"

[authorization.roles]
{{- range $k, $v := $a.roles }}
{{ $k | quote }} = {{ $v | quote }}
{{- end }}

# These two decide who may write, next to the role. In the Community Edition
# they do not hide anything from readers.
[acl]
default_access = {{ ternary "allow_all" "deny_all" $a.peopleMayWrite | quote }}
service_token_default_access = "allow_all"
require_tenant_scope = false
{{- range $a.exclusiveWriters }}

[[acl.exclusive_writers]]
graphs = {{ .graphs | toJson }}
subjects = {{ .subjects | toJson }}
{{- end }}

[audit]
enabled = {{ $a.audit }}
{{- end -}}

{{- define "indentiadb.serverToml" -}}
{{- $s := .Values.server -}}
[server]
bind_address = "0.0.0.0"
port = 7001
max_connections = {{ int $s.maxConnections }}
request_timeout_secs = {{ int $s.requestTimeoutSecs }}
enable_cors = false
enable_compression = true

[limits]
max_results = {{ int64 $s.maxResults }}
{{- range $k, $v := $s.maxResultsPerSubject }}

[limits.actor_limits.{{ $k | quote }}]
max_results = {{ int64 $v }}
{{- end }}

[security]
auth_config_path = "/config/security.toml"
allow_insecure_bind_without_auth = false
tls_enabled = false
trust_forwarded_headers = false

[observability]
log_level = {{ $s.logLevel | quote }}
log_format = {{ $s.logFormat | quote }}
metrics_enabled = {{ $s.metrics }}
health_enabled = true

[fts]
enabled = {{ $s.fullTextSearch }}
{{- with .Values.extraConfig }}

{{ . }}
{{- end }}
{{- end -}}
