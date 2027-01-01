#!/bin/sh
# Een Pulsar naast de zelfstandige Scholar op uw eigen machine, met Pulsar Console, en Scholar die er een topic uit leest.
#   sh deploy/helm/lokaal/pulsar.sh        daarna: sh deploy/helm/lokaal/stub.sh
# Wie Scholar gewoon wil gebruiken heeft dit niet nodig: de chart leest een Pulsar die er al is (docs/ingest.md).
set -eu
CONTEXT=${CONTEXT:-docker-desktop} NS=scholar
hier=$(cd "$(dirname "$0")" && pwd)
k() { kubectl --context "$CONTEXT" --namespace "$NS" "$@"; }

# Op een schone machine bestaat de namespace nog niet: start.sh komt pas na Pulsar.
kubectl --context "$CONTEXT" get namespace "$NS" >/dev/null 2>&1 || kubectl --context "$CONTEXT" create namespace "$NS"
# Een achtergebleven PVC kan ook na het verwijderen van de StatefulSet nog 3.x-data bevatten.
image=$(k get statefulset pulsar --ignore-not-found -o jsonpath='{.spec.template.spec.containers[0].image}')
volume=$(k get pvc data-pulsar-0 --ignore-not-found -o name)
case "$image" in
  */apachepulsar/pulsar:5.0.2) ;;
  *) if [ -n "$image$volume" ]; then
       echo "Bestaande Pulsar-installatie of data gevonden. Test eerst een migratie op een kopie in een aparte omgeving. De installatie is gestopt." >&2
       exit 1
     fi ;;
esac
# Draait Zarf in dit cluster, dan herschrijft het anders de namen van de images naar zijn eigen register.
kubectl --context "$CONTEXT" label namespace "$NS" zarf.dev/agent=ignore --overwrite >/dev/null

if ! k get secret scholar-pulsar >/dev/null 2>&1; then
  map=$(mktemp -d); trap 'rm -rf "$map"' EXIT
  for naam in encryptie sessie jwt; do (umask 077; openssl rand -hex 24 | tr -d '\n' > "$map/$naam"); done
  k create secret generic scholar-pulsar --from-file="$map"
fi
k apply -f "$hier/pulsar.yaml"
k rollout status statefulset/pulsar --timeout=600s
AANVOER=1 sh "$hier/start.sh"
k rollout status deployment/pulsarconsole --timeout=600s
cat <<T

Pulsar Console:  http://localhost:8482   (aanmelden met een account hierboven)
Aanvoer:         http://localhost:8483   (aanmelden als redacteur)
Documenten:      sh deploy/helm/lokaal/stub.sh --aantal 40
Weghalen:        kubectl --context $CONTEXT -n $NS delete -f deploy/helm/lokaal/pulsar.yaml && sh deploy/helm/lokaal/start.sh
T
