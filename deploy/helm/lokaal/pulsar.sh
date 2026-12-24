#!/bin/sh
# Pulsar naast Scholar in de Kubernetes van Docker Desktop, met Aanvoer die er rapporten op zet.
#   sh deploy/helm/lokaal/pulsar.sh
set -eu
CONTEXT=${CONTEXT:-docker-desktop} NS=scholar
hier=$(cd "$(dirname "$0")" && pwd)
k() { kubectl --context "$CONTEXT" --namespace "$NS" "$@"; }

kubectl --context "$CONTEXT" get namespace "$NS" >/dev/null 2>&1 || kubectl --context "$CONTEXT" create namespace "$NS"
k apply -f "$hier/pulsar.yaml"
k rollout status statefulset/pulsar --timeout=600s
AANVOER=1 sh "$hier/start.sh"
cat <<T

Aanvoer:   http://localhost:8483   (aanmelden als redacteur)
T
