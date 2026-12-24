{{- define "scholar.labels" -}}
{{ include "scholar.selector" . }}
app.kubernetes.io/part-of: scholar
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- end -}}
{{- define "scholar.selector" -}}
app.kubernetes.io/name: scholar
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
{{- define "scholar.wikiLabels" -}}
{{ include "scholar.wikiSelector" . }}
app.kubernetes.io/part-of: scholar
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- end -}}
{{- define "scholar.wikiSelector" -}}
app.kubernetes.io/name: scholar-wiki
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "scholar.aanvoerLabels" -}}
{{ include "scholar.aanvoerSelector" . }}
app.kubernetes.io/part-of: scholar
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- end -}}
{{- define "scholar.aanvoerSelector" -}}
app.kubernetes.io/name: scholar-aanvoer
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{/* dict "root" $ "image" .Values.image "what" "image" */}}
{{- define "scholar.image" -}}
{{- with (.root.Values.global.imageRegistry | default .image.registry) }}{{ . }}/{{ end -}}
{{- if .image.digest -}}
{{- printf "%s@%s" .image.repository .image.digest -}}
{{- else -}}
{{- printf "%s:%s" .image.repository (required (printf "set %s.tag or %s.digest" .what .what) (.image.tag | toString)) -}}
{{- end -}}
{{- end -}}

{{- define "scholar.podSecurityContext" -}}
{{- if .Capabilities.APIVersions.Has "security.openshift.io/v1" -}}
{{- toYaml (omit .Values.podSecurityContext "fsGroup" "fsGroupChangePolicy" "runAsUser" "runAsGroup") -}}
{{- else -}}
{{- toYaml .Values.podSecurityContext -}}
{{- end -}}
{{- end -}}

{{- define "scholar.tenant" -}}
{{- $t := required "global.tenant is required: the short name of the organisation" .Values.global.tenant -}}
{{- if not (regexMatch "^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$" $t) }}{{ fail "global.tenant: use a-z, 0-9 and - only" }}{{ end -}}
{{- $t -}}
{{- end -}}

{{- define "scholar.publicUrl" -}}
{{- $u := required "publicUrl is required: the address in the browser" .Values.publicUrl -}}
{{- if not (regexMatch "^https?://[^/]+$" $u) }}{{ fail "publicUrl: scheme and host only, without a path or a slash at the end" }}{{ end -}}
{{- $u -}}
{{- end -}}

{{- define "scholar.graphdb" -}}http://{{ include "indentiadb.fullname" .Subcharts.graphdb }}:{{ .Values.graphdb.service.port }}{{- end -}}
{{- define "scholar.wikidb" -}}http://{{ include "indentiadb.fullname" .Subcharts.wikidb }}:{{ .Values.wikidb.service.port }}{{- end -}}
{{- define "scholar.keySecret" -}}{{ .Values.wiki.existingKeySecret | default (printf "%s-wiki-keys" .Release.Name) }}{{- end -}}

{{- define "scholar.closed" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: ["ALL"]
{{- end -}}

{{- define "scholar.s3Env" -}}
{{- with .Values.documents.s3 }}
- {name: SCHOLAR_S3_URL, value: {{ .url | quote }}}
- {name: SCHOLAR_S3_BUCKET, value: {{ .bucket | quote }}}
- {name: SCHOLAR_S3_REGION, value: {{ .region | quote }}}
- name: SCHOLAR_S3_ACCESS_KEY
  valueFrom:
    secretKeyRef: {name: {{ required "documents.s3.existingSecret is required" .existingSecret }}, key: ACCESS_KEY}
- name: SCHOLAR_S3_SECRET_KEY
  valueFrom:
    secretKeyRef: {name: {{ .existingSecret }}, key: SECRET_KEY}
{{- end }}
{{- end -}}
