package indentia.wiki.actions_test

import data.indentia.wiki.actions
import rego.v1

vraag(actie, wie, soort, rollen, eigenaar) := {
	"action": actie, "user_id": wie, "caller_type": soort, "roles": rollen,
	"entity": {"uri": "https://id.indentia.ai/x", "owner": eigenaar},
}

test_beoordelaar_keurt_voorstel_van_een_ander_goed if {
	actions.decision.allow with input as vraag("wiki.voorstel.goedkeuren", "bea", "user", ["wiki:beoordelaar"], "rob")
}

test_niemand_keurt_een_eigen_voorstel_goed if {
	d := actions.decision with input as vraag("wiki.voorstel.goedkeuren", "bea", "user", ["wiki:beoordelaar", "admin"], "bea")
	not d.allow
	"een eigen voorstel goedkeuren kan niet" in d.reasons
}

test_een_voorstel_zonder_voorsteller_wordt_niet_goedgekeurd if {
	not actions.decision.allow with input as vraag("wiki.voorstel.goedkeuren", "bea", "user", ["wiki:beoordelaar"], "")
}

test_redacteur_stelt_voor_en_keurt_niet if {
	actions.decision.allow with input as vraag("wiki.voorstel.doen", "rob", "user", ["wiki:redacteur"], "")
	not actions.decision.allow with input as vraag("wiki.voorstel.goedkeuren", "rob", "user", ["wiki:redacteur"], "bea")
}

test_de_machine_stelt_voor_en_keurt_niet if {
	actions.decision.allow with input as vraag("wiki.voorstel.doen", "wiki-dienst", "service", [], "")
	not actions.decision.allow with input as vraag("wiki.voorstel.goedkeuren", "wiki-dienst", "service", ["wiki:beoordelaar"], "rob")
}

test_een_lezer_stelt_niets_voor if {
	not actions.decision.allow with input as vraag("wiki.voorstel.doen", "lot", "user", ["wiki:lezer"], "")
}

test_een_mens_schrijft_geen_bronnen if {
	not actions.decision.allow with input as vraag("wiki.bron.toevoegen", "bea", "user", ["wiki:beoordelaar"], "")
}

test_wie_voorstelde_trekt_in_en_een_ander_niet if {
	actions.decision.allow with input as vraag("wiki.voorstel.intrekken", "rob", "user", ["wiki:redacteur"], "rob")
	not actions.decision.allow with input as vraag("wiki.voorstel.intrekken", "rob", "user", ["wiki:redacteur"], "bea")
	not actions.decision.allow with input as vraag("wiki.voorstel.intrekken", "rob", "user", ["wiki:redacteur"], "")
	not actions.decision.allow with input as vraag("wiki.voorstel.intrekken", "lot", "user", ["wiki:lezer"], "lot")
}

test_een_redacteur_vervangt_een_voorstel_van_de_machine if {
	actions.decision.allow with input as vraag("wiki.voorstel.intrekken", "rob", "user", ["wiki:redacteur"], "wiki-dienst")
	not actions.decision.allow with input as vraag("wiki.voorstel.intrekken", "wiki-dienst", "service", [], "wiki-dienst")
}
