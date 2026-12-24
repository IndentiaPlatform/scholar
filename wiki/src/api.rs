//! De HTTP-kant. Elke aanroep draagt het token van de lezer zelf; daarmee leest en schrijft hij ook in IndentiaDB.
//! De dienst voegt daar geen recht aan toe.

use crate::besluit::Wie;
use crate::invoer::{self, Aanhaling, Nieuw, Stuk};
use crate::keurder::{Taalmodel, GEDULD};
use crate::model::{steun, Oordeel, Soort};
use crate::opslag::{Claim, Onderwerp, Opslag, Stand, Verzoek, Wijziging};
use crate::pagina::{self, Blad};
use crate::schrijver::{maak, Bronkast, Meter, Voortgang};
use crate::{okf, tekst, Fout, Uitkomst};
use axum::extract::{DefaultBodyLimit, FromRequestParts, Path, State};
use axum::http::{header, request::Parts, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use jsonwebtoken::jwk::JwkSet;
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

impl IntoResponse for Fout {
    fn into_response(self) -> Response {
        let s = StatusCode::from_u16(self.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        (s, Json(json!({"fout": self.tekst}))).into_response()
    }
}

/// Wie er binnenkomt. Dezelfde uitgever en sleutels als IndentiaDB gebruikt, dus beide lezen hetzelfde uit een token.
#[derive(Clone)]
pub struct Poort {
    pub issuer: String,
    pub jwks_url: String,
    pub publiek: String,
    /// Wie een geldig token van deze organisatie heeft maar geen wikirol, mag lezen.
    pub iedereen_leest: bool,
    sleutels: Arc<RwLock<Option<(Instant, JwkSet)>>>,
    http: reqwest::Client,
}

impl Poort {
    pub fn new(issuer: String, jwks_url: String, publiek: String) -> Self {
        Poort {
            issuer,
            jwks_url,
            publiek,
            iedereen_leest: false,
            sleutels: Arc::default(),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .expect("http-client"),
        }
    }

    async fn sleutel(&self, kid: &str) -> Uitkomst<DecodingKey> {
        let zoek = |s: &JwkSet| s.find(kid).and_then(|k| DecodingKey::from_jwk(k).ok());
        let mag_opnieuw = match &*self.sleutels.read().await {
            // Een onbekende sleutel haalt de lijst hooguit eens per 10 seconden opnieuw op.
            Some((op, s)) => match zoek(s) {
                Some(k) if op.elapsed() < Duration::from_secs(300) => return Ok(k),
                _ => op.elapsed() > Duration::from_secs(10),
            },
            None => true,
        };
        if mag_opnieuw {
            let weg = |_| Fout::new(503, "De inlogdienst is niet bereikbaar.");
            let s: JwkSet = self
                .http
                .get(&self.jwks_url)
                .send()
                .await
                .map_err(weg)?
                .json()
                .await
                .map_err(weg)?;
            *self.sleutels.write().await = Some((Instant::now(), s));
        }
        self.sleutels
            .read()
            .await
            .as_ref()
            .and_then(|(_, s)| zoek(s))
            .ok_or_else(|| Fout::new(401, "Log opnieuw in."))
    }

    pub async fn wie(&self, h: &HeaderMap, tenant: &str) -> Uitkomst<Wie> {
        let nee = || Fout::new(401, "Log opnieuw in.");
        let token = h
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .ok_or_else(nee)?;
        let kop = decode_header(token).map_err(|_| nee())?;
        if !matches!(
            kop.alg,
            Algorithm::EdDSA | Algorithm::RS256 | Algorithm::ES256
        ) {
            return Err(nee());
        }
        let k = self.sleutel(&kop.kid.ok_or_else(nee)?).await?;
        let mut v = Validation::new(kop.alg);
        v.set_issuer(&[&self.issuer]);
        v.set_audience(&[&self.publiek]);
        v.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        let c = decode::<Value>(token, &k, &v).map_err(|_| nee())?.claims;
        if c["urn:indentia:tenant"] != json!(tenant) {
            return Err(Fout::new(
                403,
                "Dit account hoort bij een andere organisatie.",
            ));
        }
        let t = |k: &str| c[k].as_str().unwrap_or_default().to_string();
        let mut rollen: Vec<String> = c["roles"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter(|r| r.starts_with("wiki:"))
            .map(str::to_string)
            .collect();
        if rollen.is_empty() && self.iedereen_leest {
            rollen.push("wiki:lezer".into());
        }
        if rollen.is_empty() || t("sub").is_empty() {
            return Err(Fout::new(403, "U hebt geen toegang tot deze kennisbank."));
        }
        let naam = bijschrift(&t("name"), h, &t("email"), &t("sub"));
        Ok(Wie {
            naam,
            id: t("sub"),
            rollen,
            mens: true,
            token: token.into(),
        })
    }
}

/// De naam bij een wijziging. Het token van het platform draagt er geen; Scholar kent haar wel en stuurt haar mee. Het is alleen
/// een bijschrift: wat iemand mag en wie iemand is, komt uit het token.
fn bijschrift(token: &str, h: &HeaderMap, email: &str, sub: &str) -> String {
    let kop = h
        .get("x-wiki-naam")
        .and_then(|v| std::str::from_utf8(v.as_bytes()).ok())
        .unwrap_or_default();
    [token, kop, email, sub]
        .iter()
        .map(|n| tekst::norm(n).chars().take(80).collect::<String>())
        .find(|n| !n.is_empty())
        .unwrap_or_default()
}

#[derive(Clone)]
pub struct App {
    pub o: Opslag,
    pub m: Taalmodel,
    pub kast: Bronkast,
    pub poort: Poort,
    /// Alleen lokaal: het adres van de proeflogin.
    pub proeflogin: Option<String>,
    pub werk: Arc<Mutex<BTreeMap<String, (String, Meter)>>>,
}

pub struct Ik(Wie);

impl FromRequestParts<App> for Ik {
    type Rejection = Fout;
    async fn from_request_parts(p: &mut Parts, a: &App) -> Uitkomst<Self> {
        a.poort.wie(&p.headers, &a.o.p.tenant).await.map(Ik)
    }
}

type Antwoord = Uitkomst<Json<Value>>;
fn goed() -> Antwoord {
    Ok(Json(json!({"ok": true})))
}
fn schrijft(w: &Wie) -> Uitkomst<()> {
    if w.heeft("redacteur") || w.heeft("beoordelaar") {
        Ok(())
    } else {
        Err(Fout::new(
            403,
            "Een lezer kan dit niet. Meld wat er niet klopt, dan kijkt een redacteur.",
        ))
    }
}

async fn wiki(State(a): State<App>, Ik(w): Ik) -> Antwoord {
    let st = a.o.lees(&w.token).await?;
    let mut j = st.model(&a.o, &w);
    j["maken"] = json!(a.m.is_er() && !a.kast.0.is_empty());
    Ok(Json(j))
}

#[derive(Deserialize)]
struct Proefzin {
    tekst: String,
    claims: Vec<String>,
    #[serde(default)]
    citaten: Vec<Aanhaling>,
}

async fn controleer(
    State(a): State<App>,
    Ik(w): Ik,
    Json(z): Json<Proefzin>,
) -> Uitkomst<Json<tekst::Controle>> {
    let mut st = a.o.lees(&w.token).await?;
    let mut nieuw = Nieuw::default();
    for c in z.citaten.iter().take(12) {
        nieuw.claim(&mut st, &a.kast, c)?;
    }
    let b = st.bewijs(&z.claims)?;
    Ok(Json(tekst::controleer(&z.tekst, &b)))
}

/// Zoekt een aangewezen citaat op, zonder iets te schrijven. Zo ziet de schrijver meteen of het letterlijk in de bron staat.
async fn citaat(
    State(a): State<App>,
    Ik(w): Ik,
    Json(c): Json<Aanhaling>,
) -> Uitkomst<Json<Claim>> {
    schrijft(&w)?;
    let mut st = a.o.lees(&w.token).await?;
    Nieuw::default().claim(&mut st, &a.kast, &c).map(Json)
}

/// Harde controles, dan de keurder, dan vastleggen. Alleen het laatste schrijft.
async fn leg_voor(a: &App, w: &Wie, r: &Verzoek) -> Antwoord {
    let mut st = a.o.lees(&w.token).await?;
    let mut nieuw = Nieuw::default();
    for c in r.citaten.iter().take(60) {
        nieuw.claim(&mut st, &a.kast, c)?;
    }
    vastleggen(a, w, r, &st, &nieuw, Instant::now() + GEDULD).await
}

/// `st` kent de nieuwe citaten al; de graaf krijgt ze pas als het voorstel zelf door de controles is.
async fn vastleggen(
    a: &App,
    w: &Wie,
    r: &Verzoek,
    st: &Stand,
    nieuw: &Nieuw,
    tot: Instant,
) -> Antwoord {
    let vs = a.o.versies(st, r)?;
    let os = a.m.keur_alles(st, &vs, tot).await;
    let echt = a.o.lees(&w.token).await?;
    nieuw.meld_aan(&a.o, &a.kast, &r.wijzigingen, &echt).await?;
    // Is een citaat er net bij gekomen, dan staat zijn definitieve naam pas na opnieuw lezen vast.
    let echt = a.o.lees(&w.token).await?;
    let id =
        a.o.stel_voor(w, &echt, r, &vs, &os, &a.m.iri(&a.o.p.tenant))
            .await?;
    Ok(Json(json!({"id": id, "oordelen": os})))
}

/// Een artikel dat elders is geschreven, bijvoorbeeld in het gesprek met de assistent. Wie het indient, is de voorsteller.
async fn artikel(State(a): State<App>, Ik(w): Ik, Json(s): Json<Stuk>) -> Antwoord {
    if !s.proef {
        schrijft(&w)?;
    }
    let mut st = a.o.lees(&w.token).await?;
    let (r, nieuw, af) = invoer::stuk(&mut st, &a.kast, &s)?;
    if s.proef {
        return Ok(Json(json!({"id": null, "afgevallen": af})));
    }
    let Json(mut j) = vastleggen(&a, &w, &r, &st, &nieuw, Instant::now() + GEDULD).await?;
    j["afgevallen"] = json!(af);
    Ok(Json(j))
}

/// Een heel artikel zoals de bewerker het instuurt. Met `proef` komt terug wat er zou gebeuren, per regel; zonder `proef` wordt
/// het verschil met de wiki één voorstel. Kan één regel niet, dan gaat er niets door: in de bewerker is dat te herstellen.
async fn bewerk(State(a): State<App>, Ik(w): Ik, Json(b): Json<Blad>) -> Antwoord {
    schrijft(&w)?;
    let mut st = a.o.lees(&w.token).await?;
    let echt = st.clone();
    let u = pagina::verschil(&mut st, &a.o.p, &a.kast, &b)?;
    let uit = json!({"id": null, "artikel": u.id, "ok": u.goed(), "regels": u.regels, "kop": u.kop, "telling": u.telling, "gebleven": u.gebleven});
    if b.proef {
        return Ok(Json(uit));
    }
    if !u.goed() {
        let reden = Some(u.kop.clone())
            .filter(|k| !k.is_empty())
            .or_else(|| u.regels.iter().find(|r| !r.ok).map(|r| r.reden.clone()))
            .unwrap_or_default();
        return Err(Fout::new(422, format!("Tegengehouden. {reden}")));
    }
    let r = u
        .verzoek
        .as_ref()
        .ok_or_else(|| Fout::new(422, "Er is niets veranderd."))?;
    let Json(mut j) = vastleggen(&a, &w, r, &st, &u.nieuw, Instant::now() + GEDULD).await?;
    for (k, v) in uit
        .as_object()
        .into_iter()
        .flatten()
        .filter(|x| x.0 != "id")
    {
        j[k] = v.clone();
    }
    // Werkte iemand verder aan een voorstel dat nog wacht, dan komt dit ervoor in de plaats. Het oude gaat pas weg als het nieuwe er staat.
    if let Some(oud) = &b.vervangt {
        if let Err(f) =
            a.o.trek_in(&w, &echt, oud, "Vervangen door een nieuwer voorstel")
                .await
        {
            j["let_op"] = json!(format!("Het vorige voorstel staat er nog. {}", f.tekst));
        }
    }
    Ok(Json(j))
}

async fn trek_in(
    State(a): State<App>,
    Ik(w): Ik,
    Path(id): Path<String>,
    Json(b): Json<Besluit>,
) -> Antwoord {
    let st = a.o.lees(&w.token).await?;
    a.o.trek_in(&w, &st, &id, &b.reden).await?;
    goed()
}

/// De artikelen zoals ze eruitzien als dit voorstel erdoor komt.
async fn voorbeeld(State(a): State<App>, Ik(w): Ik, Path(id): Path<String>) -> Antwoord {
    a.o.lees(&w.token)
        .await?
        .voorbeeld(&a.o, &id)
        .map(Json)
        .ok_or_else(|| Fout::new(404, "Over dit voorstel is al besloten."))
}

async fn geschiedenis(State(a): State<App>, Ik(w): Ik, Path(id): Path<String>) -> Antwoord {
    let l = a.o.lees(&w.token).await?.geschiedenis(&a.o, &id);
    if l.is_empty() {
        return Err(Fout::new(404, "Dit artikel bestaat niet."));
    }
    Ok(Json(json!(l)))
}

async fn van_toen(
    State(a): State<App>,
    Ik(w): Ik,
    Path((id, nr)): Path<(String, usize)>,
) -> Antwoord {
    a.o.lees(&w.token)
        .await?
        .van_toen(&a.o, &id, nr)
        .map(Json)
        .ok_or_else(|| Fout::new(404, "Deze versie bestaat niet."))
}

#[derive(Deserialize)]
struct Bestanden {
    bestanden: Vec<OkfBestand>,
}
#[derive(Deserialize)]
struct OkfBestand {
    naam: String,
    tekst: String,
}

/// Bewerkte OKF-bestanden worden elk een voorstel. Een fout in het ene bestand houdt het andere niet tegen.
async fn okf_in(State(a): State<App>, Ik(w): Ik, Json(b): Json<Bestanden>) -> Antwoord {
    schrijft(&w)?;
    if b.bestanden.is_empty() || b.bestanden.len() > 20 {
        return Err(Fout::new(422, "Kies 1 tot 20 bestanden."));
    }
    let (mut uit, tot) = (Vec::new(), Instant::now() + GEDULD);
    for f in &b.bestanden {
        let r = async {
            let mut st = a.o.lees(&w.token).await?;
            let i = invoer::okf(&mut st, &a.o, &a.kast, &f.naam, &f.tekst)?;
            let id = match &i.verzoek {
                Some(r) => vastleggen(&a, &w, r, &st, &i.nieuw, tot).await?.0["id"].clone(),
                None => Value::Null,
            };
            let t = &i.telling;
            Ok::<_, Fout>(json!({"naam": f.naam, "titel": i.titel, "voorstel": id, "gewijzigd": t.gewijzigd, "nieuw": t.nieuw, "weg": t.weg, "verplaatst": t.verplaatst, "kop": t.kop, "afgevallen": i.af}))
        }
        .await;
        uit.push(r.unwrap_or_else(|e| json!({"naam": f.naam, "fout": e.tekst})));
    }
    Ok(Json(json!({"bestanden": uit})))
}

async fn stel_voor(State(a): State<App>, Ik(w): Ik, Json(r): Json<Verzoek>) -> Antwoord {
    schrijft(&w)?;
    // Getelde zinnen en de soort van een voorstel horen bij de machine; een mens kan ze niet zelf invullen.
    if r.wijzigingen
        .iter()
        .any(|x| x.velden.contains_key("reeks") || x.velden.contains_key("telling"))
    {
        return Err(Fout::new(
            422,
            "Een getelde zin verandert u niet met de hand.",
        ));
    }
    leg_voor(
        &a,
        &w,
        &Verzoek {
            soort: "mens".into(),
            ..r
        },
    )
    .await
}

#[derive(Deserialize)]
struct Besluit {
    #[serde(default)]
    keuze: Option<Vec<String>>,
    #[serde(default)]
    gelezen: bool,
    #[serde(default)]
    reden: String,
}

async fn keur_goed(
    State(a): State<App>,
    Ik(w): Ik,
    Path(id): Path<String>,
    Json(b): Json<Besluit>,
) -> Antwoord {
    let st = a.o.lees(&w.token).await?;
    a.o.keur_goed(&w, &st, &id, b.keuze.as_deref(), b.gelezen)
        .await?;
    goed()
}

async fn wijs_af(
    State(a): State<App>,
    Ik(w): Ik,
    Path(id): Path<String>,
    Json(b): Json<Besluit>,
) -> Antwoord {
    let st = a.o.lees(&w.token).await?;
    a.o.wijs_af(&w, &st, &id, b.keuze.as_deref(), &b.reden)
        .await?;
    goed()
}

#[derive(Deserialize)]
struct Opmerking {
    #[serde(default)]
    zin: Option<String>,
    #[serde(default)]
    artikel: Option<String>,
    #[serde(default)]
    antwoord_op: Option<String>,
    tekst: String,
}

async fn meld(State(a): State<App>, Ik(w): Ik, Json(m): Json<Opmerking>) -> Antwoord {
    let st = a.o.lees(&w.token).await?;
    let over = match (m.antwoord_op, m.zin, m.artikel) {
        (Some(x), ..) => Onderwerp::Antwoord(x),
        (_, Some(x), _) => Onderwerp::Zin(x),
        (_, _, Some(x)) => Onderwerp::Artikel(x),
        _ => return Err(Fout::new(422, "Zeg eerst waar het over gaat.")),
    };
    a.o.meld(&w, &st, &over, &m.tekst).await?;
    goed()
}

async fn sluit(State(a): State<App>, Ik(w): Ik, Path(id): Path<String>) -> Antwoord {
    let st = a.o.lees(&w.token).await?;
    a.o.sluit(&w, &st, &id).await?;
    goed()
}

#[derive(Deserialize)]
struct Terug {
    soort: Soort,
    plek: String,
}

/// Terugdraaien is een voorstel met de vorige inhoud. Was er geen vorige, dan is het een voorstel om de zin weg te halen.
async fn terug(State(a): State<App>, Ik(w): Ik, Json(t): Json<Terug>) -> Antwoord {
    schrijft(&w)?;
    let st = a.o.lees(&w.token).await?;
    let nu = st
        .geldend(t.soort, &t.plek)
        .ok_or_else(|| Fout::new(404, "Deze tekst staat niet meer op de pagina."))?;
    let oud = nu
        .versie
        .basis
        .as_ref()
        .and_then(|b| st.versies.get(&a.o.p.versie(t.soort, &t.plek, b)));
    let mut velden: BTreeMap<String, String> = nu
        .versie
        .velden
        .keys()
        .map(|k| (k.clone(), String::new()))
        .collect();
    let steun = match oud {
        Some(o) => {
            velden.extend(o.versie.velden.clone());
            o.versie.steun.clone()
        }
        None => {
            velden = [("ingetrokken".to_string(), "Teruggedraaid".to_string())].into();
            vec![]
        }
    };
    leg_voor(
        &a,
        &w,
        &Verzoek {
            aanleiding: "Terugdraaien".into(),
            reden: if oud.is_some() {
                "De vorige tekst terugzetten."
            } else {
                "De zin weer weghalen."
            }
            .into(),
            soort: "terug".into(),
            citaten: vec![],
            wijzigingen: vec![Wijziging {
                soort: t.soort,
                plek: Some(t.plek),
                pagina: None,
                velden,
                steun,
                basis: Some(nu.hash.clone()),
            }],
        },
    )
    .await
}

/// Een publicatie vervalt. Zinnen met ander bewijs houden dat over, zinnen zonder ander bewijs gaan van de pagina. Beide als
/// voorstel van de machine: ook dit beslist een mens.
async fn vervalt(State(a): State<App>, Ik(w): Ik, Path(id): Path<String>) -> Antwoord {
    schrijft(&w)?;
    let st = a.o.lees(&w.token).await?;
    let werk = st
        .werken
        .get(&id)
        .ok_or_else(|| Fout::new(404, "Deze publicatie staat niet in de kennisbank."))?;
    let ws: Vec<Wijziging> = [Soort::Zin, Soort::Verband]
        .into_iter()
        .flat_map(|s| st.alles(s))
        .filter_map(|g| {
            let rest: Vec<String> = g
                .versie
                .claims()
                .into_iter()
                .filter(|c| st.claims.get(c).is_none_or(|c| c.werk != id))
                .collect();
            if rest.len() == g.versie.steun.len() {
                return None;
            }
            let velden = if rest.is_empty() {
                [(
                    "ingetrokken".to_string(),
                    format!("De enige bron vervalt: {}", werk.titel),
                )]
                .into()
            } else {
                BTreeMap::new()
            };
            Some(Wijziging {
                soort: g.versie.soort,
                plek: Some(g.versie.plek.clone()),
                pagina: None,
                velden,
                steun: steun(&rest),
                basis: Some(g.hash.clone()),
            })
        })
        .collect();
    if ws.is_empty() {
        return Err(Fout::new(422, "Geen enkele zin steunt op deze publicatie."));
    }
    let (n, mut tegen) = (ws.len(), Vec::new());
    // Haalt een zin zonder dit citaat de harde controles niet meer, dan gaat ook die zin weg.
    let ws: Vec<Wijziging> = ws
        .into_iter()
        .map(|mut x| {
            let r = Verzoek {
                aanleiding: "x".into(),
                reden: String::new(),
                soort: String::new(),
                citaten: vec![],
                wijzigingen: vec![x.clone()],
            };
            if let Err(f) = a.o.versies(&st, &r) {
                tegen.push(f.tekst);
                x.velden = [(
                    "ingetrokken".to_string(),
                    format!("Zonder {} blijft er te weinig bewijs over", werk.titel),
                )]
                .into();
            }
            x
        })
        .collect();
    let r = Verzoek {
        aanleiding: "Een publicatie vervalt".into(),
        reden: format!(
            "{} telt niet meer mee. Aangevraagd door {}.",
            werk.titel, w.naam
        ),
        soort: "vervalt".into(),
        citaten: vec![],
        wijzigingen: ws,
    };
    let Json(mut j) = leg_voor(&a, &a.o.dienst, &r).await?;
    j["zinnen"] = json!(n);
    Ok(Json(j))
}

async fn okf_lijst(State(a): State<App>, Ik(w): Ik) -> Antwoord {
    Ok(Json(json!(okf::bundel(&a.o.lees(&w.token).await?, &a.o))))
}

async fn okf_zip(State(a): State<App>, Ik(w): Ik) -> Uitkomst<Response> {
    let z = okf::zip(&okf::bundel(&a.o.lees(&w.token).await?, &a.o))
        .map_err(|_| Fout::new(500, "De bundel kon niet worden gemaakt."))?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{}-okf.zip\"", a.o.p.kb),
            ),
        ],
        z,
    )
        .into_response())
}

async fn kast(State(a): State<App>, Ik(w): Ik) -> Antwoord {
    schrijft(&w)?;
    Ok(Json(json!(a.kast.0.values().map(|b| json!({"id": b.werk.id, "titel": b.werk.titel, "instituut": b.werk.instituut, "jaar": b.werk.jaar, "paginas": b.bladzijden.len().saturating_sub(1)})).collect::<Vec<_>>())))
}

#[derive(Deserialize)]
struct Opdracht {
    werken: Vec<String>,
    onderwerp: String,
}

async fn maken(State(a): State<App>, Ik(w): Ik, Json(r): Json<Opdracht>) -> Antwoord {
    schrijft(&w)?;
    let (id, meter) = (uuid::Uuid::now_v7().to_string(), Meter::default());
    {
        let mut l = a.werk.lock().unwrap_or_else(|e| e.into_inner());
        if l.values()
            .any(|(wie, m)| *wie == w.id && !m.lock().unwrap_or_else(|e| e.into_inner()).klaar)
        {
            return Err(Fout::new(
                409,
                "Er loopt al een opdracht van u. Wacht tot die klaar is.",
            ));
        }
        while l.len() >= 50 {
            l.pop_first();
        }
        l.insert(id.clone(), (w.id.clone(), meter.clone()));
    }
    tokio::spawn(async move {
        let r = maak(&a.o, &a.m, &a.kast, &r.werken, &r.onderwerp, &meter).await;
        let mut v = meter.lock().unwrap_or_else(|e| e.into_inner());
        v.klaar = true;
        match r {
            Ok(id) => v.voorstel = Some(id),
            Err(f) => v.fout = Some(f.tekst),
        }
    });
    Ok(Json(json!({"id": id})))
}

async fn stand_van(
    State(a): State<App>,
    Ik(w): Ik,
    Path(id): Path<String>,
) -> Uitkomst<Json<Voortgang>> {
    let l = a.werk.lock().unwrap_or_else(|e| e.into_inner());
    let (_, m) = l
        .get(&id)
        .filter(|(wie, _)| *wie == w.id)
        .ok_or_else(|| Fout::new(404, "Deze opdracht bestaat niet meer."))?;
    let v = m.lock().unwrap_or_else(|e| e.into_inner()).clone();
    Ok(Json(v))
}

/// Alleen lokaal. In productie zet de toegangspoort het token op de aanvraag en bestaat dit pad niet.
async fn proeflogin(State(a): State<App>, Path(pad): Path<String>) -> Antwoord {
    let u = a
        .proeflogin
        .as_ref()
        .ok_or_else(|| Fout::new(404, "Er is geen proeflogin."))?;
    if !(pad == "personen"
        || pad
            .strip_prefix("token/")
            .is_some_and(|w| w.bytes().all(|b| b.is_ascii_lowercase())))
    {
        return Err(Fout::new(404, "Er is geen proeflogin."));
    }
    let weg = |_| Fout::new(503, "De proeflogin antwoordt niet.");
    Ok(Json(
        a.poort
            .http
            .get(format!("{u}/{pad}"))
            .send()
            .await
            .map_err(weg)?
            .json()
            .await
            .map_err(weg)?,
    ))
}

async fn koppen(mut r: Response) -> Response {
    let h = r.headers_mut();
    for (k, v) in [
        (
            "content-security-policy",
            "default-src 'none'; frame-ancestors 'none'",
        ),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
    ] {
        h.insert(k, HeaderValue::from_static(v));
    }
    r
}

pub fn router(a: App) -> Router {
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/api/proeflogin/{*pad}", get(proeflogin))
        .route("/api/wiki", get(wiki))
        .route("/api/controleer", post(controleer))
        .route("/api/voorstellen", post(stel_voor))
        .route("/api/voorstellen/{id}/goedkeuren", post(keur_goed))
        .route("/api/voorstellen/{id}/afwijzen", post(wijs_af))
        .route("/api/voorstellen/{id}/intrekken", post(trek_in))
        .route("/api/voorstellen/{id}/pagina", get(voorbeeld))
        .route("/api/pagina", post(bewerk))
        .route("/api/geschiedenis/{pagina}", get(geschiedenis))
        .route("/api/geschiedenis/{pagina}/{nr}", get(van_toen))
        .route("/api/meldingen", post(meld))
        .route("/api/meldingen/{id}/sluiten", post(sluit))
        .route("/api/terug", post(terug))
        .route("/api/bronnen/{id}/vervalt", post(vervalt))
        .route("/api/citaten", post(citaat))
        .route("/api/artikel", post(artikel))
        .route("/api/okf", get(okf_lijst).post(okf_in))
        .route("/api/okf.zip", get(okf_zip))
        .route("/api/kast", get(kast))
        .route("/api/maken", post(maken))
        .route("/api/maken/{id}", get(stand_van))
        .layer(DefaultBodyLimit::max(1024 * 1024))
        .layer(axum::middleware::map_response(koppen))
        .with_state(a)
}

/// Het oordeel dat bij een geladen versie hoort, als er al een is.
pub fn oordeel_of(m: &BTreeMap<String, Oordeel>, plek: &str) -> Oordeel {
    m.get(plek).cloned().unwrap_or_else(Oordeel::ongekeurd)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn de_naam_komt_uit_het_token_dan_van_scholar_dan_het_adres() {
        let mut h = HeaderMap::new();
        assert_eq!(bijschrift("", &h, "a@b.nl", "123"), "a@b.nl");
        assert_eq!(bijschrift("", &h, "", "123"), "123");
        h.insert(
            "x-wiki-naam",
            header::HeaderValue::from_bytes("Zoë de  Wit".as_bytes()).unwrap(),
        );
        assert_eq!(bijschrift("", &h, "a@b.nl", "123"), "Zoë de Wit");
        assert_eq!(bijschrift("Bea", &h, "a@b.nl", "123"), "Bea");
        h.insert(
            "x-wiki-naam",
            header::HeaderValue::from_bytes(&[0xff, 0xfe]).unwrap(),
        );
        assert_eq!(bijschrift("", &h, "a@b.nl", "123"), "a@b.nl");
    }
}
