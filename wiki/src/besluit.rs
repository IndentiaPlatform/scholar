//! Eerst een getekend besluit van de besluitdienst, dan één GovernedCommit (ADR-293). Zonder handtekening schrijft
//! IndentiaDB niets. Het patroon komt uit effectgraaf (`crates/effect-api/src/governed.rs`, eigen code van Indentia).

use crate::ig::{waarde, Ig};
use crate::rdf::{Patch, ID, IGOV};
use crate::tekst::sha256;
use crate::{Fout, Uitkomst};
use serde_json::{json, Value};
use std::time::Duration;

pub const ONTOLOGIE: &str = include_str!("../ontologie/kennisbank.ttl");
pub const VORMEN: &str = include_str!("../ontologie/vormen.ttl");
pub const DIENST: &str = "wiki-dienst";

/// Wie er schrijft. Voor een mens is `token` zijn eigen token; IndentiaDB stelt daaruit zelf vast wie hij is.
#[derive(Clone, Debug)]
pub struct Wie {
    pub id: String,
    pub naam: String,
    pub rollen: Vec<String>,
    pub mens: bool,
    pub token: String,
}

impl Wie {
    pub fn iri(&self, tenant: &str) -> String {
        format!(
            "{ID}identity/{}/{tenant}/{}",
            if self.mens { "person" } else { "agent" },
            crate::rdf::segment(&self.id)
        )
    }
    pub fn heeft(&self, rol: &str) -> bool {
        self.rollen.iter().any(|r| r == &format!("wiki:{rol}"))
    }
}

pub struct Handeling<'a> {
    pub actie: &'a str,
    pub soort: &'a str,
    pub doel: &'a str,
    /// Wie het voorstel deed; de besluitdienst weigert als dat dezelfde persoon is.
    pub eigenaar: &'a str,
    pub reden: &'a str,
}

pub struct Release {
    pub id: String,
    pub schema: String,
    pub vormen: String,
}

pub fn release() -> Release {
    let (schema, vormen) = (sha256(ONTOLOGIE), sha256(VORMEN));
    Release {
        id: format!("wiki-{}", &sha256(&format!("{schema}|{vormen}"))[..16]),
        schema,
        vormen,
    }
}

#[derive(Clone)]
pub struct Besluiter {
    pub ig: Ig,
    url: String,
    sleutel: String,
    http: reqwest::Client,
    pub tenant: String,
}

pub fn commit_iri(tenant: &str, mutatie: &str) -> String {
    format!("{ID}sources/{tenant}/_governance/commits/{mutatie}")
}

impl Besluiter {
    pub fn new(ig: Ig, url: &str, sleutel: String, tenant: &str) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .expect("http-client");
        Besluiter {
            ig,
            url: url.trim_end_matches('/').to_string(),
            sleutel,
            http,
            tenant: tenant.to_string(),
        }
    }

    /// Zet de ontologie en de vormen actief voor de tenant. Nog een keer hetzelfde is geen fout. Is er al een andere release,
    /// dan toetst IndentiaDB eerst alles wat er staat aan de nieuwe vormen, en zet de wijzer pas om als dat klopt. Klopt het
    /// niet, dan blijft de oude release gelden en start de motor niet.
    pub async fn activeer(&self, beheer: &str) -> Uitkomst<String> {
        let r = release();
        let g = format!("{ID}sources/{}/_governance", self.tenant);
        let nu = self.ig.select(beheer, &format!("SELECT ?r ?n WHERE {{ GRAPH <{g}> {{ <{g}/ontology> <{IGOV}activeRelease> ?r . OPTIONAL {{ <{g}/ontology> <{IGOV}migrationRevision> ?n }} }} }}")).await?;
        if let Some(rij) = nu.first() {
            let van = waarde(rij, "r").rsplit('/').next().unwrap_or_default();
            if van != r.id {
                let stand = waarde(rij, "n").parse().unwrap_or(0);
                self.stap_over(beheer, van, &r, stand).await?;
                return Ok(r.id);
            }
        }
        self.ig.post(beheer, "/governance/ontology/activate", &json!({"tenant_id": self.tenant, "release_id": r.id, "schema_hash": r.schema, "shapes_hash": r.vormen, "shapes_document": VORMEN})).await?;
        Ok(r.id)
    }

    async fn stap_over(&self, beheer: &str, van: &str, r: &Release, stand: u64) -> Uitkomst<()> {
        let (id, nieuw) = (uuid::Uuid::now_v7(), || uuid::Uuid::now_v7().to_string());
        let nu = chrono::Utc::now();
        let bewijs = format!("urn:indentia:scholar-wiki:release:{}", r.id);
        let v = self.ig.post(beheer, "/governance/ontology/migrations/verify", &json!({
            "schema_version": "1.0", "mutation_id": nieuw(), "migration_id": id, "tenant_id": self.tenant, "expected_ledger_revision": stand,
            "source_release_id": van, "candidate_release_id": r.id, "candidate_schema_hash": r.schema, "candidate_shapes_hash": r.vormen, "candidate_shapes_document": VORMEN,
            "migration_evidence_ref": bewijs, "migration_commit_ids": [], "verified_at": nu, "compatibility_until": nu + chrono::Duration::days(30),
        })).await?;
        self.ig.post(beheer, "/governance/ontology/migrations/activate", &json!({
            "schema_version": "1.0", "mutation_id": nieuw(), "migration_id": id, "tenant_id": self.tenant, "expected_ledger_revision": v["ledger_revision"],
            "approval_proof_ref": bewijs, "activated_at": chrono::Utc::now(),
        })).await?;
        Ok(())
    }

    /// Het besluit over precies deze wijziging. Een weigering is een 403 met de reden van de besluitdienst.
    pub async fn besluit(
        &self,
        wie: &Wie,
        h: &Handeling<'_>,
        mutatie: &str,
        hash: &str,
    ) -> Uitkomst<Value> {
        let r = release();
        let vraag = json!({
            "input": {"tenant_id": self.tenant, "user_id": wie.id, "roles": wie.rollen, "domains": ["wiki"], "caller_type": if wie.mens { "user" } else { "service" },
                      "entity_type": h.soort, "action": h.actie, "entity": {"uri": h.doel, "domain": "wiki", "owner": h.eigenaar}},
            "mutation_id": mutatie, "patch_hash": hash, "purpose": "kennisbeheer", "ontology_release_id": r.id, "ontology_schema_hash": r.schema,
        });
        let a = self
            .http
            .post(format!("{}/v1/action-decisions", self.url))
            .bearer_auth(&self.sleutel)
            .json(&vraag)
            .send()
            .await
            .map_err(|_| {
                Fout::new(
                    503,
                    "De besluitdienst is niet bereikbaar. Er is niets gewijzigd.",
                )
            })?;
        let status = a.status().as_u16();
        let v: Value = a.json().await.unwrap_or(Value::Null);
        if status != 200 {
            return Err(Fout::new(
                if status == 401 || status == 403 {
                    403
                } else {
                    503
                },
                format!("De besluitdienst gaf geen besluit ({status})."),
            ));
        }
        if v["result"]["allow"] != json!(true) || !v["result"]["proof"].is_string() {
            let redenen: Vec<&str> = v["result"]["reasons"]
                .as_array()
                .map(|a| a.iter().filter_map(Value::as_str).collect())
                .unwrap_or_default();
            return Err(Fout::new(
                403,
                format!(
                    "Dit mag niet: {}.",
                    if redenen.is_empty() {
                        "het beleid staat het niet toe".to_string()
                    } else {
                        redenen.join(", ")
                    }
                ),
            ));
        }
        Ok(v)
    }

    pub fn aanvraag(
        &self,
        wie: &Wie,
        h: &Handeling<'_>,
        mutatie: &str,
        p: &Patch,
        besluit: &Value,
    ) -> Value {
        let (r, u) = (release(), &besluit["result"]);
        let lijst = |l: &[crate::rdf::Feit]| l.iter().map(|f| f.json()).collect::<Vec<_>>();
        json!({
            "schema_version": "1.0", "mutation_id": mutatie, "tenant_id": self.tenant,
            "ontology": {"release_id": r.id, "schema_hash": r.schema},
            "intent": {"action_type": h.actie, "purpose": "kennisbeheer", "reason": h.reden},
            "policy": {"decision_id": besluit["decision_id"], "subject": wie.id, "allow": true, "policy_revision": u["policy_revision"], "proof": u["proof"], "expires_at": u["expires_at"], "obligations": u["obligations"]},
            "facts": {"delete": lijst(&p.eraf), "insert": lijst(&p.erbij)},
            "preconditions": {"required": lijst(&p.nodig), "absent": lijst(&p.afwezig)},
            "decision_trace": {"trace_id": uuid::Uuid::now_v7().to_string(), "purpose": "kennisbeheer"},
        })
    }

    pub async fn leg_vast(
        &self,
        wie: &Wie,
        h: &Handeling<'_>,
        mutatie: &str,
        p: &Patch,
    ) -> Uitkomst<Value> {
        let b = self.besluit(wie, h, mutatie, &p.hash()).await?;
        self.ig
            .post(
                &wie.token,
                "/governed/commit",
                &self.aanvraag(wie, h, mutatie, p, &b),
            )
            .await
            .map_err(leesbaar)
    }
}

/// De weigering van de database in gewone taal; de regel uit `vormen.ttl` blijft letterlijk staan.
fn leesbaar(f: Fout) -> Fout {
    let regel = VORMEN
        .lines()
        .filter_map(|l| l.split("sh:message \"").nth(1)?.split('"').next())
        .find(|m| f.tekst.contains(m));
    match (f.status, regel) {
        (_, Some(m)) => Fout::new(422, format!("De database weigert dit. {m}")),
        (409, _) => Fout::new(409, "Iemand anders was u voor. Laad de pagina opnieuw."),
        (403, _) if f.tekst.contains("an agent may only set proposed") => {
            Fout::new(403, "De database weigert dit. Alleen een mens keurt goed.")
        }
        (401 | 403, _) => Fout::new(403, format!("De database weigert dit. {}", f.tekst)),
        _ => f,
    }
}
