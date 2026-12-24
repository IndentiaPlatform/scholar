#!/bin/sh
# Zet echte publicaties van scholar.indentia.ai als silver-ready op het topic van de lokale Pulsar (pulsar.sh).
#   sh deploy/helm/lokaal/stub.sh --aantal 40                  de eerste veertig met een open licentie
#   sh deploy/helm/lokaal/stub.sh --aantal 10 --vraag waterstof
#   sh deploy/helm/lokaal/stub.sh --weg tno-1032279            trek een document weer in
#   sh deploy/helm/lokaal/stub.sh --dicht tno-1032279          alleen nog voor een groep; --open maakt het weer voor iedereen
#   sh deploy/helm/lokaal/stub.sh --titel tno-1032279 "Anders"  alleen een andere titel
# Draait als Job in het cluster, op het image van de ingest. Het script zelf zit niet in dat image.
# Voor een installatie met Zarf: NS=indentia-scholar sh deploy/helm/lokaal/stub.sh
set -eu
CONTEXT=${CONTEXT:-docker-desktop} NS=${NS:-scholar}
hier=$(cd "$(dirname "$0")" && pwd)
k() { kubectl --context "$CONTEXT" --namespace "$NS" "$@"; }
# Het image van de ingest zoals het in dit cluster draait.
image=$(k get deployment scholar -o jsonpath='{.spec.template.spec.containers[?(@.name=="ingest")].image}')
[ -n "$image" ] || { echo "in namespace $NS draait Scholar niet met een ingest" >&2; exit 1; }
k create configmap scholar-stub --from-file="$hier/../../../ingest/stub.py" --dry-run=client -o yaml | k apply -f - >/dev/null
# Elk argument als JSON-tekst, zodat een zoekvraag met spaties of aanhalingstekens heel blijft.
lijst=; for a in "$@"; do lijst="$lijst, \"$(printf %s "$a" | sed 's/[\\"]/\\&/g')\""; done
job=$(k create -o name -f - <<Y
apiVersion: batch/v1
kind: Job
metadata: {generateName: scholar-stub-}
spec:
  backoffLimit: 0
  ttlSecondsAfterFinished: 3600
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      enableServiceLinks: false
      securityContext: {runAsNonRoot: true, seccompProfile: {type: RuntimeDefault}}
      containers:
        - name: stub
          image: $image
          command: [python, /stub/stub.py$lijst]
          env:
            - {name: PULSAR_URL, value: "pulsar://pulsar:6650"}
            - {name: PULSAR_TOPIC, value: "persistent://public/default/silver-ready"}
            - {name: PULSAR_TOPIC_WIJZIGINGEN, value: "persistent://public/default/partial-updates"}
          resources: {requests: {cpu: 10m, memory: 64Mi}, limits: {memory: 512Mi}}
          securityContext: {allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: {drop: [ALL]}}
          volumeMounts: [{name: stub, mountPath: /stub, readOnly: true}]
      volumes: [{name: stub, configMap: {name: scholar-stub}}]
Y
)
k wait --for=condition=Ready pod -l "job-name=${job#job.batch/}" --timeout=120s >/dev/null 2>&1 || true
k logs --follow "$job"
[ "$(k get "$job" -o jsonpath='{.status.failed}')" = "" ]
