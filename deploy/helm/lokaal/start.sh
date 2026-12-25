#!/bin/sh
# Zelfstandige Scholar in Kubernetes van Docker Desktop, met een eigen Keycloak.
#   sh deploy/helm/lokaal/start.sh [bladzijden.json]
# Opnieuw draaien werkt een bestaande installatie bij; sleutels en gegevens blijven.
set -eu
CONTEXT=${CONTEXT:-docker-desktop} NS=scholar
hier=$(cd "$(dirname "$0")" && pwd)
k() { kubectl --context "$CONTEXT" --namespace "$NS" "$@"; }
toeval() { openssl rand -hex "$1"; }

kubectl --context "$CONTEXT" get namespace "$NS" >/dev/null 2>&1 || kubectl --context "$CONTEXT" create namespace "$NS"
# Draait Zarf in dit cluster, dan herschrijft het anders de namen van de images naar zijn eigen register.
kubectl --context "$CONTEXT" label namespace "$NS" zarf.dev/agent=ignore --overwrite >/dev/null

# Via een bestand in een eigen map en niet als argument: argumenten zijn voor elk proces te lezen.
if ! k get secret scholar-proef >/dev/null 2>&1; then
  map=$(mktemp -d); trap 'rm -rf "$map"' EXIT
  for naam in client-secret beheer redacteur beoordelaar lezer; do (umask 077; toeval 12 | tr -d '\n' > "$map/$naam"); done
  k create secret generic scholar-proef --from-file="$map"
fi

sed "s/realm: \"SOM\"/realm: \"$(cksum < "$hier/keycloak.yaml" | tr ' ' -)\"/" "$hier/keycloak.yaml" | k apply -f -

# De bladzijden waarin de wiki citaten nakijkt. Zonder bestand start de wiki met een leeg exemplaar.
if ! k get pvc scholar-bladzijden >/dev/null 2>&1; then
  k apply -f - <<Y
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: scholar-bladzijden}
spec:
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
Y
  k apply -f - <<Y
apiVersion: v1
kind: Pod
metadata: {name: bladzijden-laden}
spec:
  restartPolicy: Never
  automountServiceAccountToken: false
  containers:
    - name: laden
      image: docker.io/library/busybox:1.37
      command: [sleep, "3600"]
      volumeMounts: [{name: doel, mountPath: /doel}]
  volumes: [{name: doel, persistentVolumeClaim: {claimName: scholar-bladzijden}}]
Y
  k wait --for=condition=Ready pod/bladzijden-laden --timeout=180s
  if [ -n "${1:-}" ]; then k cp "$1" bladzijden-laden:/doel/bronnen.json; else k exec bladzijden-laden -- sh -c 'echo "[]" > /doel/bronnen.json'; fi
  k exec bladzijden-laden -- chmod 0644 /doel/bronnen.json
  k delete pod bladzijden-laden --grace-period=1
fi

# Staat Pulsar er (pulsar.sh), dan leest Scholar het topic.
pulsar=$(k get statefulset pulsar --ignore-not-found -o name)
# Zo ook de webapp Aanvoer (aanvoer.sh).
aanvoer=${AANVOER:-$(k get deployment scholar-aanvoer --ignore-not-found -o name)}
bestond=$(k get deployment scholar --ignore-not-found -o name)
helm --kube-context "$CONTEXT" --namespace "$NS" upgrade --install scholar "$hier/../scholar" --values "$hier/values.yaml" ${pulsar:+--values "$hier/values-pulsar.yaml"} ${aanvoer:+--values "$hier/values-aanvoer.yaml"}
# Een nieuw gebouwd image heeft dezelfde tag; zonder herstart merkt het cluster dat niet.
[ -z "$bestond" ] || k rollout restart deployment/scholar deployment/scholar-wiki
[ -z "$aanvoer" ] || k rollout restart deployment/scholar-aanvoer
k rollout status deployment/keycloak --timeout=600s
k rollout status statefulset/scholar-graphdb --timeout=600s
k rollout status statefulset/scholar-wikidb --timeout=600s
k rollout status deployment/scholar-wiki --timeout=600s
k rollout status deployment/scholar --timeout=600s
[ -z "$aanvoer" ] || k rollout status deployment/scholar-aanvoer --timeout=900s


cat <<T

Scholar:   http://localhost:8480
Accounts:  redacteur, beoordelaar en lezer. Het wachtwoord van een account:
  kubectl --context $CONTEXT -n $NS get secret scholar-proef -o jsonpath='{.data.redacteur}' | base64 -d; echo
Weghalen:  kubectl --context $CONTEXT delete namespace $NS      (met alle gegevens)
T
