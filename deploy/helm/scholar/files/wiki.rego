# Wie mag wat in de kennisbank. abac-engine (sparql-proxy) vraagt dit document op en ondertekent het besluit;
# IndentiaDB weigert een schrijfactie zonder die handtekening. Registratie: opa_path /v1/data/indentia/wiki/actions/decision.
package indentia.wiki.actions

import rego.v1

default allow := false

decision := {
	"allow": allow,
	"reasons": reasons,
	"policy_revision": revision,
	"obligations": [{"kind": "require_purpose"}],
}

default revision := "wiki-2"

revision := data.policy_metadata.revision

mens if {
	input.caller_type == "user"
	input.user_id != ""
}

dienst if {
	input.caller_type == "service"
	input.user_id == "wiki-dienst"
}

rol(r) if r in input.roles

allow if {
	input.action in {"wiki.bron.toevoegen", "wiki.melding.doen"}
	dienst
}

allow if {
	input.action == "wiki.voorstel.doen"
	dienst
}

allow if {
	input.action in {"wiki.voorstel.doen", "wiki.melding.sluiten"}
	mens
	some r in ["wiki:redacteur", "wiki:beoordelaar"]
	rol(r)
}

# Een voorstel intrekken doet de voorsteller zelf. Wat de machine voorlegde, mag elke redacteur vervangen door een eigen voorstel.
allow if {
	input.action == "wiki.voorstel.intrekken"
	mens
	some r in ["wiki:redacteur", "wiki:beoordelaar"]
	rol(r)
	object.get(input.entity, "owner", "") in {input.user_id, "wiki-dienst"}
}

# entity.owner is de voorsteller. Ook een beheerder keurt een eigen voorstel niet goed.
allow if {
	input.action in {"wiki.voorstel.goedkeuren", "wiki.voorstel.afwijzen"}
	mens
	rol("wiki:beoordelaar")
	not eigen_goedkeuring
}

eigen_goedkeuring if {
	input.action == "wiki.voorstel.goedkeuren"
	object.get(input.entity, "owner", "") in {"", input.user_id}
}

reasons contains "een eigen voorstel goedkeuren kan niet" if eigen_goedkeuring

reasons contains "deze rol mag dit niet" if {
	not allow
	not eigen_goedkeuring
}
