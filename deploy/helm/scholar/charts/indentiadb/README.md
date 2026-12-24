# IndentiaDB Community Edition with Helm

One IndentiaDB server on Kubernetes or OpenShift, with a volume and with access
control on. The chart has no switch to turn access control off.

## Install

```sh
helm install graph deploy/community/helm/indentiadb \
  --namespace graph --create-namespace \
  --set image.tag=<version>
```

The chart generates one token for each entry in `auth.serviceTokens` and keeps it
on every upgrade. Read it and use it:

```sh
TOKEN=$(kubectl -n graph get secret graph-indentiadb-tokens -o jsonpath='{.data.admin}' | base64 -d)
kubectl -n graph port-forward service/graph-indentiadb 7001:7001 &
curl -H "Authorization: Bearer $TOKEN" --data-urlencode 'query=SELECT * { ?s ?p ?o } LIMIT 5' \
  http://127.0.0.1:7001/sparql
```

A request without a token gets a 401.

## Without internet access

The chart needs one image. Copy it to your own registry and point the chart at it:

```sh
skopeo copy --all docker://ghcr.io/indentiaplatform/indentiadb:<version> \
  docker://registry.example.internal/indentiaplatform/indentiadb:<version>
helm install graph indentiadb-0.1.0.tgz \
  --set image.registry=registry.example.internal --set image.tag=<version>
```

`helm package deploy/community/helm/indentiadb` makes the `.tgz`. The server does
not call out. It only fetches the keys of an OIDC provider or a policy service,
when you configure one.

## Who may do what

Community has roles for the whole database: `read`, `write` and `admin`.
[examples/people-and-services.yaml](examples/people-and-services.yaml) shows
service tokens next to people who sign in with OpenID Connect. Rights per graph and
tenant isolation need Enterprise. One restriction per graph does work:
`auth.exclusiveWriters` reserves graphs for named service tokens.

| Value | What it does |
|---|---|
| `auth.serviceTokens` | Workload identities. `name` is the key in the Secret, `subject` the name in the audit log. |
| `auth.existingTokenSecret` | Your own Secret with one key per entry. Use it with Argo CD or `helm template`: Helm cannot look up the existing Secret there and would make new tokens each time. A token is `igsvc_` and 64 hexadecimal characters. |
| `auth.defaultPermission` | What someone with a valid token but without a mapped role may do: `none` or `read`. |
| `auth.oidc` | People. `roleMapping` maps a role in the token to a role of the database. |
| `auth.peopleMayWrite` | Needed next to a write role before people can write. |
| `policyProof` | The public key of the service that signs governed commits. |
| `networkPolicy.from` | The pods that may reach the database. |

## As a dependency

Every text under `auth`, `policyProof`, `server` and `networkPolicy` may hold a
template, so a parent chart can pass on its own settings. Use `alias` to run more
than one database:

```yaml
# Chart.yaml of the parent
dependencies:
  - name: indentiadb
    alias: graphdb
    version: 0.1.0
    repository: file://../indentiadb
# values.yaml of the parent
graphdb:
  auth:
    serviceTokens:
      - {name: app, subject: my-app, roles: [writer], tenant: "{{ .Values.global.tenant }}"}
```

The parent finds the address and the tokens with
`{{ include "indentiadb.fullname" .Subcharts.graphdb }}` and
`{{ include "indentiadb.tokenSecret" .Subcharts.graphdb }}`. The chart uses
`global.imageRegistry` and `global.imagePullSecrets` when they are set.

## Data

- The volume holds the write-ahead log and the checkpoints. It stays after
  `helm uninstall`; `persistence.whenDeleted: Delete` changes that.
- There is one server and no replication. An upgrade stops it and starts it again.
- Take backups with `indentiagraph backup`, or with snapshots of the volume.
- On SIGTERM the server writes a checkpoint. Raise `terminationGracePeriodSeconds`
  for a large database, otherwise the next start replays the log.
