//! Lezen uit en schrijven naar IndentiaDB. Er is geen andere opslag: wat hier niet in de graaf staat, bestaat niet.

use crate::besluit::{commit_iri, Besluiter, Handeling, Wie};
use crate::ig::{waarde, Rij};
use crate::model::{
    statuswissel, Gelezen, Oordeel, Plaats, Soort, Steun, Versie, GESTELD, GOED, VERVALLEN,
};
use crate::rdf::{Feit, Feiten, Obj, Patch, DCT, ID, IDOC, IGOV, PROV, RDF};
use crate::tekst::{self, Bewijs, Controle};
use crate::{Fout, Uitkomst};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Hoeveel statuswijzigingen in één commit passen. IndentiaDB zet er per stuk twee voorwaarden bij en staat er standaard
/// vijftig toe (`limits.max_triple_patterns`). Een groot artikel gaat daarom in meer commits, elk voor zich heel.
const WISSELS: usize = 20;

const LABEL: &str = "http://www.w3.org/2000/01/rdf-schema#label";

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Werk {
    pub id: String,
    #[serde(default)]
    pub iri: String,
    pub instituut: String,
    pub titel: String,
    pub jaar: i64,
    #[serde(default)]
    pub nummer: Option<String>,
    pub url: String,
    #[serde(default)]
    pub pdf: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Claim {
    pub id: String,
    #[serde(default)]
    pub iri: String,
    pub werk: String,
    /// 0 is de samenvatting op de vindplaats.
    pub pagina: i64,
    pub citaat: String,
    #[serde(default)]
    pub taal: String,
    #[serde(default)]
    pub voor: String,
    #[serde(default)]
    pub na: String,
    /// Publicaties uit dezelfde reeks tellen samen als één onafhankelijke bron.
    #[serde(default)]
    pub groep: String,
    #[serde(default)]
    pub let_op: Option<String>,
}

/// Eén statuswijziging uit de geschiedenis die IndentiaDB beschermt.
#[derive(Clone, Debug)]
pub struct Wissel {
    pub versie: String,
    pub naar: String,
    pub reden: String,
    pub op: String,
    pub wie: String,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Voorstel {
    pub id: String,
    pub aanleiding: String,
    pub reden: String,
    pub soort: String,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Melding {
    pub id: String,
    /// De zin of het artikel waar het over gaat.
    pub plek: String,
    /// `zin` of `artikel`.
    pub over: String,
    /// De melding waar deze op antwoordt; leeg bij het begin van een gesprek.
    pub antwoord_op: String,
    pub tekst: String,
    pub op: String,
    pub door: String,
    pub gesloten: bool,
}

/// Alles wat een lezer met dit token mag zien, uit één leesronde.
#[derive(Clone, Debug, Default)]
pub struct Stand {
    pub titel: String,
    pub beschrijving: String,
    pub werken: BTreeMap<String, Werk>,
    pub claims: BTreeMap<String, Claim>,
    pub versies: BTreeMap<String, Gelezen>,
    pub status: BTreeMap<String, String>,
    pub wissels: Vec<Wissel>,
    pub voorstellen: BTreeMap<String, Voorstel>,
    pub meldingen: Vec<Melding>,
    pub namen: BTreeMap<String, String>,
    /// Titels van artikelen die de schrijver nog aan het maken is.
    pub titels: BTreeMap<String, String>,
    /// Per graaf welke plek naar welke versie wijst. De lezer volgt de status; dit is voor queries en voor de vormen.
    wijzers: BTreeSet<(String, String, String)>,
}

impl Stand {
    /// Werkt de aanwijzers en statussen bij na een geslaagde commit, zodat het volgende stuk niet alles opnieuw leest. Schreef
    /// iemand anders ertussendoor, dan klopt een voorwaarde in dat stuk niet meer en weigert de database het.
    fn verwerk(&mut self, p: &Patch) {
        let (wijzer, status) = (
            format!("{IDOC}currentVersion"),
            format!("{IGOV}assetStatus"),
        );
        for f in &p.eraf {
            if let (true, Obj::Iri(o)) = (f.p == wijzer, &f.o) {
                self.wijzers
                    .remove(&(f.graaf.clone(), f.s.clone(), o.clone()));
            }
        }
        for f in &p.erbij {
            match &f.o {
                Obj::Iri(o) if f.p == wijzer => {
                    self.wijzers
                        .insert((f.graaf.clone(), f.s.clone(), o.clone()));
                }
                Obj::Iri(o) if f.p == status => {
                    self.status.insert(f.s.clone(), o.clone());
                }
                _ => {}
            }
        }
    }
    /// De geldende versie van een plek. De status is leidend, want die kan alleen langs de goedkeuring veranderen.
    /// Een versie waarvan de inhoud niet bij haar hash past, telt niet.
    pub fn geldend(&self, s: Soort, plek: &str) -> Option<&Gelezen> {
        self.goedgekeurd()
            .find(|(_, v)| v.versie.soort == s && v.versie.plek == plek && v.heel())
            .map(|x| x.1)
    }
    fn goedgekeurd(&self) -> impl Iterator<Item = (&String, &Gelezen)> {
        self.versies
            .iter()
            .filter(|(iri, _)| self.status.get(*iri).is_some_and(|s| s == GOED))
    }
    /// Alles wat nu op de pagina's staat, zonder wat is ingetrokken.
    pub fn alles(&self, s: Soort) -> Vec<&Gelezen> {
        self.goedgekeurd()
            .map(|x| x.1)
            .filter(|v| v.versie.soort == s && v.heel() && !v.versie.ingetrokken())
            .collect()
    }
    /// Goedgekeurde versies die iemand buiten de kennisbank om heeft veranderd.
    pub fn geknoeid(&self) -> Vec<&Gelezen> {
        self.goedgekeurd()
            .map(|x| x.1)
            .filter(|v| !v.heel())
            .collect()
    }
    pub fn zinnen(&self, pagina: &str) -> Vec<&Gelezen> {
        let mut z: Vec<_> = self
            .alles(Soort::Zin)
            .into_iter()
            .filter(|v| v.versie.pagina.as_deref() == Some(pagina))
            .collect();
        crate::blik::op_volgorde(&mut z);
        z
    }
    /// De laatste wijziging van een versie naar deze status: wie het deed, wanneer en waarom.
    pub fn wissel(&self, versie: &str, naar: &str) -> Option<&Wissel> {
        self.wissels
            .iter()
            .rev()
            .find(|w| w.versie == versie && w.naar == naar)
    }
    pub fn naam(&self, iri: &str) -> String {
        self.namen
            .get(iri)
            .cloned()
            .unwrap_or_else(|| iri.rsplit('/').next().unwrap_or(iri).to_string())
    }
    pub fn bewijs(&self, claims: &[String]) -> Uitkomst<Vec<Bewijs<'_>>> {
        claims
            .iter()
            .map(|c| {
                let c = self
                    .claims
                    .get(c)
                    .ok_or_else(|| Fout::new(422, format!("Het citaat {c} bestaat niet.")))?;
                let w = self.werken.get(&c.werk).ok_or_else(|| {
                    Fout::new(422, format!("De publicatie {} bestaat niet.", c.werk))
                })?;
                Ok(Bewijs {
                    citaat: &c.citaat,
                    jaar: w.jaar,
                    titel: &w.titel,
                })
            })
            .collect()
    }
    /// De controles die een voorstel tegenhouden, wie het ook doet.
    pub fn controleer(&self, v: &Versie) -> Uitkomst<Controle> {
        let goed = Controle {
            ok: true,
            bron: true,
            cijfers: vec![],
            reden: String::new(),
        };
        let b = self.bewijs(&v.claims())?;
        Ok(match v.soort {
            _ if v.ingetrokken() => goed,
            Soort::Kop if v.veld("titel").trim().is_empty() => Controle {
                ok: false,
                reden: "Een artikel heeft een titel nodig.".into(),
                ..goed
            },
            Soort::Kop => goed,
            Soort::Zin if !v.veld("reeks").is_empty() => goed,
            Soort::Zin if v.eigen() && !b.is_empty() => Controle {
                ok: false,
                reden: "Eigen tekst draagt geen citaat.".into(),
                ..goed
            },
            Soort::Zin if v.eigen() => tekst::controleer_eigen(v.veld("tekst"), v.veld("vorm")),
            Soort::Zin => tekst::controleer(v.veld("tekst"), &b),
            Soort::Verband => tekst::controleer(v.veld("verband"), &b),
            Soort::Tegenspraak
                if ["voor", "tegen"]
                    .iter()
                    .any(|k| !v.steun.iter().any(|s| s.kant == *k)) =>
            {
                Controle {
                    ok: false,
                    bron: false,
                    cijfers: vec![],
                    reden: "Een tegenspraak heeft aan beide kanten een citaat nodig.".into(),
                }
            }
            Soort::Tegenspraak => {
                tekst::controleer(&format!("{} {}", v.veld("vraag"), v.veld("uitleg")), &b)
            }
        })
    }
}

/// Wat iemand wil veranderen. `basis` is de hash van de versie die de voorsteller voor zich had.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Wijziging {
    pub soort: Soort,
    #[serde(default)]
    pub plek: Option<String>,
    #[serde(default)]
    pub pagina: Option<String>,
    #[serde(default)]
    pub velden: BTreeMap<String, String>,
    #[serde(default)]
    pub steun: Vec<Steun>,
    #[serde(default)]
    pub basis: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Verzoek {
    pub aanleiding: String,
    #[serde(default)]
    pub reden: String,
    #[serde(default)]
    pub soort: String,
    pub wijzigingen: Vec<Wijziging>,
    /// Citaten die de voorsteller zelf aanwijst en die nog niet in de graaf staan.
    #[serde(default)]
    pub citaten: Vec<crate::invoer::Aanhaling>,
}

/// Waar een melding over gaat: een zin, een heel artikel, of een eerdere melding.
#[derive(Clone, Debug)]
pub enum Onderwerp {
    Zin(String),
    Artikel(String),
    Antwoord(String),
}

#[derive(Clone)]
pub struct Opslag {
    pub p: Plaats,
    pub b: Besluiter,
    /// De machine: schrijft bronnen, stelt voor en geeft meldingen door. Goedkeuren kan zij niet.
    pub dienst: Wie,
}

fn is_id(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

fn nu() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

impl Opslag {
    async fn rijen(&self, token: &str, q: String) -> Uitkomst<Vec<Rij>> {
        self.b.ig.select(token, &q).await
    }

    pub async fn lees(&self, token: &str) -> Uitkomst<Stand> {
        // Eerst welke grafen er zijn, dan alleen die: zo leest de database nooit de grafen van andere toepassingen.
        let begin = format!("{ID}sources/{}/kennisbank/{}/", self.p.tenant, self.p.kb);
        let grafen = self.rijen(token, format!("SELECT DISTINCT ?g WHERE {{ GRAPH ?g {{ ?v <{IDOC}versionOf> ?plek }} FILTER(STRSTARTS(STR(?g), \"{begin}\")) }}")).await?;
        let mut namen: Vec<String> = grafen.iter().map(|r| waarde(r, "g").to_string()).collect();
        namen.extend([self.p.bronnen(), self.p.meldingen()]);
        let lijst: String = namen.iter().map(|g| format!("<{g}> ")).collect();
        let eigen = format!("{IDOC}knowledge-");
        let (feiten, wissels, status) = tokio::try_join!(
            self.rijen(token, format!("SELECT ?g ?s ?p ?o WHERE {{ VALUES ?g {{ {lijst}}} GRAPH ?g {{ ?s ?p ?o }} }}")),
            self.rijen(token, format!("SELECT ?s ?a ?naar ?reden ?op ?wie WHERE {{ GRAPH <{}> {{ ?s <{IGOV}asset> ?a ; <{IGOV}toStatus> ?naar ; <{IGOV}statusReason> ?reden ; <{PROV}atTime> ?op ; <{PROV}wasAssociatedWith> ?wie }} FILTER(STRSTARTS(STR(?a), \"{eigen}\")) }}", self.p.governance())),
            self.rijen(token, format!("SELECT ?a ?s WHERE {{ GRAPH <{}> {{ ?a <{IGOV}assetStatus> ?s }} FILTER(STRSTARTS(STR(?a), \"{eigen}\")) }}", self.p.governance())),
        )?;
        let mut st = Stand::default();
        let mut eig: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
        let mut bron: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
        let mut meld: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
        let kort = |p: &str| p.rsplit(['/', '#']).next().unwrap_or(p).to_string();
        for r in &feiten {
            let (g, s, p, o) = (
                waarde(r, "g"),
                waarde(r, "s"),
                waarde(r, "p"),
                waarde(r, "o"),
            );
            if g == self.p.bronnen() {
                bron.entry(s.into()).or_default().insert(kort(p), o.into());
            } else if g == self.p.meldingen() {
                meld.entry(s.into()).or_default().insert(kort(p), o.into());
            } else if p == LABEL {
                st.namen.insert(s.into(), o.into());
            } else if p == format!("{IDOC}currentVersion") {
                st.wijzers.insert((g.into(), s.into(), o.into()));
            } else {
                eig.entry(s.into()).or_default().push((p.into(), o.into()));
            }
        }
        for (iri, m) in &bron {
            let mut m = m.clone();
            let mut pak = |k: &str| m.remove(k).unwrap_or_default();
            let leeg = |s: String| (!s.is_empty()).then_some(s);
            match pak("type").strip_prefix(IDOC) {
                Some("KnowledgeBase") => {
                    (st.titel, st.beschrijving) = (pak("title"), pak("description"))
                }
                Some("Document") => {
                    let w = Werk {
                        id: pak("identifier"),
                        iri: iri.clone(),
                        instituut: pak("publisher"),
                        titel: pak("title"),
                        jaar: pak("issued").parse().unwrap_or(0),
                        nummer: leeg(pak("reportNumber")),
                        url: pak("landingPage"),
                        pdf: leeg(pak("contentUrl")),
                        sha256: leeg(pak("contentSha256")),
                    };
                    st.werken.insert(w.id.clone(), w);
                }
                Some("Claim") => {
                    let c = Claim {
                        id: pak("identifier"),
                        iri: iri.clone(),
                        werk: pak("sourceKey"),
                        pagina: pak("pageNumber").parse().unwrap_or(0),
                        citaat: pak("quote"),
                        taal: pak("language"),
                        voor: pak("quotePrefix"),
                        na: pak("quoteSuffix"),
                        groep: pak("independenceGroup"),
                        let_op: leeg(pak("quoteNote")),
                    };
                    st.claims.insert(c.id.clone(), c);
                }
                _ => {}
            }
        }
        for (iri, m) in meld {
            let pak = |k: &str| m.get(k).cloned().unwrap_or_default();
            let laatste = |x: String| x.rsplit('/').next().unwrap_or_default().to_string();
            st.meldingen.push(Melding {
                id: laatste(iri.clone()),
                over: if pak("aboutPlace").starts_with(&self.p.plek(Soort::Kop, "")) {
                    "artikel"
                } else {
                    "zin"
                }
                .into(),
                plek: laatste(pak("aboutPlace")),
                antwoord_op: laatste(pak("replyTo")),
                tekst: pak("text"),
                op: pak("created"),
                door: pak("reporterName"),
                gesloten: m.contains_key("closedAt"),
            });
        }
        let vs = self.p.voorstel("");
        for (iri, ps) in &eig {
            if let Some(id) = iri.strip_prefix(&vs) {
                let pak = |k: String| {
                    ps.iter()
                        .find(|x| x.0 == k)
                        .map(|x| x.1.clone())
                        .unwrap_or_default()
                };
                st.voorstellen.insert(
                    id.into(),
                    Voorstel {
                        id: id.into(),
                        aanleiding: pak(format!("{DCT}title")),
                        reden: pak(format!("{DCT}description")),
                        soort: pak(format!("{DCT}type")),
                    },
                );
            }
        }
        st.versies = Gelezen::uit_graaf(&self.p, &eig);
        st.status = status
            .iter()
            .map(|r| (waarde(r, "a").to_string(), waarde(r, "s").to_string()))
            .filter(|x| st.versies.contains_key(&x.0))
            .collect();
        let mut w: Vec<_> = wissels
            .iter()
            .map(|r| {
                (
                    waarde(r, "s").to_string(),
                    Wissel {
                        versie: waarde(r, "a").into(),
                        naar: waarde(r, "naar").into(),
                        reden: waarde(r, "reden").into(),
                        op: waarde(r, "op").into(),
                        wie: waarde(r, "wie").into(),
                    },
                )
            })
            .filter(|x| st.versies.contains_key(&x.1.versie))
            .collect();
        // Een uuid v7 loopt op met de tijd, dus gelijke seconden houden toch hun volgorde.
        w.sort_by(|a, b| (&a.1.op, &a.0).cmp(&(&b.1.op, &b.0)));
        st.wissels = w.into_iter().map(|x| x.1).collect();
        Ok(st)
    }

    /// Voegt publicaties en citaten toe. `bladzijde` geeft de tekst van een pagina; een citaat dat daar niet woord voor woord
    /// staat, komt er niet in. Geeft de citaten terug die zijn afgevallen.
    pub async fn bronnen(
        &self,
        titel: Option<(&str, &str)>,
        werken: &[Werk],
        claims: &[Claim],
        bladzijde: impl Fn(&str, i64) -> Option<String>,
    ) -> Uitkomst<Vec<String>> {
        let mut f = Feiten::in_graaf(self.p.bronnen());
        let soort = format!("{RDF}type");
        if let Some((t, b)) = titel {
            let kb = self.p.kennisbank();
            f.iri(&kb, soort.clone(), &format!("{IDOC}KnowledgeBase"))
                .lit(&kb, format!("{DCT}title"), t)
                .lit(&kb, format!("{DCT}description"), b);
        }
        let werk_iri = |w: &Werk| {
            if w.iri.is_empty() {
                format!("{IDOC}document/{}/{}/{}", self.p.tenant, self.p.kb, w.id)
            } else {
                w.iri.clone()
            }
        };
        for w in werken {
            let s = werk_iri(w);
            f.iri(&s, soort.clone(), &format!("{IDOC}Document"))
                .lit(&s, format!("{DCT}identifier"), &w.id)
                .lit(&s, format!("{DCT}title"), &w.titel)
                .lit(&s, format!("{DCT}publisher"), &w.instituut)
                .getal(&s, format!("{DCT}issued"), w.jaar)
                .lit(&s, format!("{IDOC}landingPage"), &w.url);
            for (p, o) in [
                ("reportNumber", &w.nummer),
                ("contentUrl", &w.pdf),
                ("contentSha256", &w.sha256),
            ] {
                if let Some(o) = o {
                    f.lit(&s, format!("{IDOC}{p}"), o);
                }
            }
        }
        let mut afgevallen = Vec::new();
        for c in claims {
            let Some((voor, na)) =
                bladzijde(&c.werk, c.pagina).and_then(|b| tekst::letterlijk(&c.citaat, &b))
            else {
                afgevallen.push(c.id.clone());
                continue;
            };
            let citaat = tekst::norm(&c.citaat);
            let s = if c.iri.is_empty() {
                format!(
                    "{IDOC}claim/{}/{}/{}",
                    self.p.tenant,
                    self.p.kb,
                    &tekst::sha256(&format!("{}|{}|{citaat}", c.werk, c.pagina))[..24]
                )
            } else {
                c.iri.clone()
            };
            f.iri(&s, soort.clone(), &format!("{IDOC}Claim"))
                .lit(&s, format!("{DCT}identifier"), &c.id)
                .lit(&s, format!("{IDOC}sourceKey"), &c.werk)
                .lit(&s, format!("{IDOC}quote"), &citaat)
                .getal(&s, format!("{IDOC}pageNumber"), c.pagina)
                .lit(&s, format!("{DCT}language"), &c.taal)
                .lit(&s, format!("{IDOC}quotePrefix"), &voor)
                .lit(&s, format!("{IDOC}quoteSuffix"), &na)
                .lit(&s, format!("{IDOC}independenceGroup"), &c.groep);
            if let Some(w) = werken.iter().find(|w| w.id == c.werk) {
                f.iri(&s, format!("{PROV}wasQuotedFrom"), &werk_iri(w));
            }
            if let Some(l) = &c.let_op {
                f.lit(&s, format!("{IDOC}quoteNote"), l);
            }
        }
        if !f.lijst.is_empty() {
            let doel = self.p.bronnen();
            let h = Handeling {
                actie: "wiki.bron.toevoegen",
                soort: "Document",
                doel: &doel,
                eigenaar: "",
                reden: "Publicaties en citaten toegevoegd",
            };
            self.b
                .leg_vast(
                    &self.dienst,
                    &h,
                    &uuid::Uuid::now_v7().to_string(),
                    &Patch {
                        erbij: f.lijst,
                        ..Default::default()
                    },
                )
                .await?;
        }
        Ok(afgevallen)
    }

    /// Maakt van een verzoek een versie, of zegt waarom het niet kan.
    fn versie(&self, st: &Stand, w: &Wijziging) -> Uitkomst<Versie> {
        let id = w
            .plek
            .clone()
            .unwrap_or_else(|| uuid::Uuid::now_v7().simple().to_string());
        if !is_id(&id) || w.pagina.as_deref().is_some_and(|p| !is_id(p)) {
            return Err(Fout::new(
                422,
                "Een artikel of zin heeft een naam van kleine letters, cijfers en streepjes.",
            ));
        }
        let oud = st.geldend(w.soort, &id);
        let hash = oud.map(|o| o.hash.clone()).or_else(|| {
            st.geknoeid()
                .iter()
                .find(|g| g.versie.soort == w.soort && g.versie.plek == id)
                .map(|g| g.hash.clone())
        });
        if hash != w.basis {
            return Err(Fout::new(
                409,
                "Deze tekst is intussen veranderd. Laad de pagina opnieuw.",
            ));
        }
        let mut velden = oud.map(|o| o.versie.velden.clone()).unwrap_or_default();
        velden.remove("poging");
        velden.extend(w.velden.iter().map(|(k, v)| (k.clone(), tekst::norm(v))));
        velden.retain(|_, v| !v.is_empty());
        let pagina = match w.soort {
            Soort::Kop => Some(id.clone()),
            Soort::Zin => oud
                .and_then(|o| o.versie.pagina.clone())
                .or_else(|| w.pagina.clone()),
            _ => None,
        };
        if w.soort == Soort::Zin && pagina.is_none() {
            return Err(Fout::new(422, "Een zin hoort bij een artikel."));
        }
        let mut v = Versie {
            soort: w.soort,
            plek: id,
            pagina,
            velden,
            steun: w.steun.clone(),
            basis: hash,
        };
        let zonder_poging = |o: &Gelezen| {
            let mut l = o.versie.velden.clone();
            l.remove("poging");
            l
        };
        if oud.is_some_and(|o| zonder_poging(o) == v.velden && o.versie.steun == v.steun) {
            return Err(Fout::new(422, "Er is niets veranderd."));
        }
        // Dezelfde inhoud is al eens voorgesteld. Een eigen nummer geeft dit voorstel een eigen versie en een eigen verloop.
        let mut n = 1;
        while st.versies.contains_key(&v.iri(&self.p)) {
            n += 1;
            v.velden.insert("poging".into(), n.to_string());
        }
        if let Some(onbekend) = v.velden.keys().find(|k| !crate::model::is_veld(k)) {
            return Err(Fout::new(422, format!("Het veld {onbekend} bestaat niet.")));
        }
        let c = st.controleer(&v)?;
        if c.ok {
            Ok(v)
        } else {
            Err(Fout::new(422, format!("Tegengehouden. {}", c.reden)))
        }
    }

    /// De harde controles over een heel verzoek, zonder iets te schrijven.
    pub fn versies(&self, st: &Stand, r: &Verzoek) -> Uitkomst<Vec<Versie>> {
        if r.wijzigingen.is_empty() || r.wijzigingen.len() > 200 || r.aanleiding.trim().is_empty() {
            return Err(Fout::new(
                422,
                "Een voorstel heeft een aanleiding en minstens één wijziging nodig.",
            ));
        }
        r.wijzigingen.iter().map(|w| self.versie(st, w)).collect()
    }

    /// Legt een voorstel vast. De versies staan daarna in de graaf met status `proposed` en op geen enkele pagina.
    pub async fn stel_voor(
        &self,
        wie: &Wie,
        st: &Stand,
        r: &Verzoek,
        versies: &[Versie],
        oordelen: &[Oordeel],
        keurder: &str,
    ) -> Uitkomst<String> {
        let id = uuid::Uuid::now_v7().to_string();
        let (voorstel, ik) = (self.p.voorstel(&id), wie.iri(&self.p.tenant));
        let reden = if r.reden.trim().is_empty() {
            "Geen reden opgegeven."
        } else {
            r.reden.trim()
        };
        let paren: Vec<(&Versie, &Oordeel)> = versies.iter().zip(oordelen).collect();
        let mut nu = st.clone();
        for deel in paren.chunks(WISSELS) {
            let st = &nu;
            let mutatie = uuid::Uuid::now_v7().to_string();
            let commit = commit_iri(&self.p.tenant, &mutatie);
            let mut p = Patch::default();
            for (v, o) in deel {
                p.erbij.extend(
                    v.feiten(&self.p, &voorstel, o, keurder, |c| {
                        st.claims
                            .get(c)
                            .map(|c| (c.iri.clone(), c.citaat.clone()))
                            .unwrap_or_default()
                    })
                    .lijst,
                );
                p.erbij.extend(
                    statuswissel(&self.p, &v.iri(&self.p), None, GESTELD, &ik, reden, &commit).0,
                );
            }
            let mut f = Feiten::in_graaf(versies[0].graaf(&self.p));
            f.iri(
                &voorstel,
                format!("{RDF}type"),
                &format!("{IDOC}KnowledgeProposal"),
            )
            .lit(&voorstel, format!("{DCT}title"), r.aanleiding.trim())
            .lit(&voorstel, format!("{DCT}description"), reden)
            .lit(
                &voorstel,
                format!("{DCT}type"),
                if r.soort.is_empty() { "mens" } else { &r.soort },
            );
            p.erbij.extend(f.lijst);
            p.erbij.push(self.naam_van(wie, &versies[0].graaf(&self.p)));
            ontdubbel(&mut p.erbij);
            self.ruim_op(
                st,
                &mut p,
                &deel.iter().map(|v| v.0.graaf(&self.p)).collect(),
                |_| false,
                |_| false,
            );
            self.b
                .leg_vast(
                    wie,
                    &Handeling {
                        actie: "wiki.voorstel.doen",
                        soort: "KnowledgeProposal",
                        doel: &voorstel,
                        eigenaar: &wie.id,
                        reden,
                    },
                    &mutatie,
                    &p,
                )
                .await?;
            nu.verwerk(&p);
        }
        Ok(id)
    }

    /// Haalt oude aanwijzers weg, ook een valse die iemand buiten de kennisbank om zette. Zo'n valse aanwijzer zou anders
    /// elke volgende schrijfactie op dit artikel laten weigeren door de vormen in de database.
    fn ruim_op(
        &self,
        st: &Stand,
        p: &mut Patch,
        grafen: &BTreeSet<String>,
        nieuw: impl Fn(&str) -> bool,
        vervangen: impl Fn(&str) -> bool,
    ) {
        let weg: Vec<Feit> = st
            .wijzers
            .iter()
            .filter(|(g, _, v)| {
                grafen.contains(g)
                    && !nieuw(v)
                    && (vervangen(v) || st.status.get(v).is_none_or(|s| s != GOED))
            })
            .map(|(g, s, v)| Feit {
                graaf: g.clone(),
                s: s.clone(),
                p: format!("{IDOC}currentVersion"),
                o: Obj::Iri(v.clone()),
            })
            .collect();
        p.nodig.extend(weg.clone());
        p.eraf.extend(weg);
    }

    fn naam_van(&self, wie: &Wie, graaf: &str) -> Feit {
        Feit {
            graaf: graaf.into(),
            s: wie.iri(&self.p.tenant),
            p: LABEL.into(),
            o: Obj::Lit(wie.naam.clone()),
        }
    }

    /// De versies van een voorstel die nog op een oordeel wachten; met `keuze` alleen die (hashes).
    fn wachtend<'a>(
        &self,
        st: &'a Stand,
        voorstel: &str,
        keuze: Option<&[String]>,
    ) -> Uitkomst<Vec<(&'a String, &'a Gelezen)>> {
        let iri = self.p.voorstel(voorstel);
        let l: Vec<_> = st
            .versies
            .iter()
            .filter(|(i, v)| {
                v.voorstel == iri
                    && st.status.get(*i).is_some_and(|s| s == GESTELD)
                    && keuze.is_none_or(|k| k.contains(&v.hash))
            })
            .collect();
        if l.is_empty() || keuze.is_some_and(|k| k.len() != l.len()) {
            Err(Fout::new(
                409,
                "Over dit voorstel is al besloten. Laad de pagina opnieuw.",
            ))
        } else {
            Ok(l)
        }
    }

    /// Waarom deze persoon deze versie niet kan goedkeuren; `None` als het wel kan.
    pub fn bezwaar(
        &self,
        wie: &Wie,
        st: &Stand,
        iri: &str,
        v: &Gelezen,
        gelezen: bool,
    ) -> Option<Fout> {
        let nee = |s, t: &str| Some(Fout::new(s, t));
        if !wie.heeft("beoordelaar") {
            return nee(403, "Alleen een beoordelaar keurt goed.");
        }
        if st
            .wissel(iri, GESTELD)
            .is_none_or(|w| w.wie == wie.iri(&self.p.tenant))
        {
            return nee(
                403,
                "U hebt dit zelf voorgesteld. Een andere beoordelaar kijkt ernaar.",
            );
        }
        if !v.heel() {
            return nee(
                409,
                "Dit voorstel is na het indienen veranderd, buiten de kennisbank om.",
            );
        }
        match st.controleer(&v.versie) {
            Err(f) => return Some(f),
            Ok(c) if !c.ok => return nee(422, &format!("Tegengehouden. {}", c.reden)),
            _ => {}
        }
        let nu = st
            .goedgekeurd()
            .find(|x| x.1.versie.soort == v.versie.soort && x.1.versie.plek == v.versie.plek)
            .map(|x| x.1.hash.clone());
        if nu != v.versie.basis {
            return nee(
                409,
                "De tekst is veranderd sinds dit voorstel. Vraag een nieuw voorstel.",
            );
        }
        if v.leesnodig() && !gelezen {
            return nee(
                422,
                if v.versie.eigen() {
                    "Vink eerst aan dat u de eigen tekst hebt gelezen."
                } else {
                    "Vink eerst aan dat u het citaat hebt gelezen."
                },
            );
        }
        None
    }

    /// Zet versies op de pagina. Alle bezwaren gaan vooraf; daarna gaan per versie oud eraf, nieuw erop en de
    /// statuswijziging samen in één commit, of helemaal niet.
    pub async fn keur_goed(
        &self,
        wie: &Wie,
        st: &Stand,
        voorstel: &str,
        keuze: Option<&[String]>,
        gelezen: bool,
    ) -> Uitkomst<()> {
        let mut l = self.wachtend(st, voorstel, keuze)?;
        // Een zin zonder artikel zou nergens te zien zijn.
        let kop = |p: &str| {
            l.iter()
                .any(|x| x.1.versie.soort == Soort::Kop && x.1.versie.plek == p)
                || st.geldend(Soort::Kop, p).is_some()
        };
        if l.iter().any(|x| {
            x.1.versie.soort == Soort::Zin && !x.1.versie.pagina.as_deref().is_some_and(kop)
        }) {
            return Err(Fout::new(422, "Keur ook de titel van het artikel goed."));
        }
        if let Some(f) = l
            .iter()
            .find_map(|(iri, v)| self.bezwaar(wie, st, iri, v, gelezen))
        {
            return Err(f);
        }
        l.sort_by_key(|x| x.1.versie.soort);
        let mut nu = st.clone();
        // Een vervanging telt voor twee: de nieuwe versie gaat erop en de oude eraf.
        for deel in l.chunks(WISSELS / 2) {
            let p = self.zet_op(wie, &nu, voorstel, deel).await?;
            nu.verwerk(&p);
        }
        Ok(())
    }

    async fn zet_op(
        &self,
        wie: &Wie,
        st: &Stand,
        voorstel: &str,
        l: &[(&String, &Gelezen)],
    ) -> Uitkomst<Patch> {
        let mutatie = uuid::Uuid::now_v7().to_string();
        let (ik, commit) = (
            wie.iri(&self.p.tenant),
            commit_iri(&self.p.tenant, &mutatie),
        );
        let mut p = Patch::default();
        let mut maker = String::new();
        let (mut nieuw, mut vervangen, mut grafen) = (
            BTreeSet::<&str>::new(),
            BTreeSet::<String>::new(),
            BTreeSet::<String>::new(),
        );
        for (iri, v) in l {
            maker = st
                .wissel(iri, GESTELD)
                .map(|w| w.wie.rsplit('/').next().unwrap_or_default().to_string())
                .unwrap_or_default();
            let (g, plek) = (v.versie.graaf(&self.p), v.versie.plek_iri(&self.p));
            let wijzer = |o: &str| Feit {
                graaf: g.clone(),
                s: plek.clone(),
                p: format!("{IDOC}currentVersion"),
                o: Obj::Iri(o.into()),
            };
            if !st
                .wijzers
                .contains(&(g.clone(), plek.clone(), iri.to_string()))
            {
                p.erbij.push(wijzer(iri));
            }
            nieuw.insert(iri.as_str());
            vervangen.extend(
                v.versie
                    .basis
                    .as_ref()
                    .map(|b| self.p.versie(v.versie.soort, &v.versie.plek, b)),
            );
            grafen.insert(g.clone());
            if v.leesnodig() {
                p.erbij.push(Feit {
                    graaf: g.clone(),
                    s: iri.to_string(),
                    p: format!("{IDOC}readBy"),
                    o: Obj::Iri(ik.clone()),
                });
            }
            let reden = st
                .voorstellen
                .get(voorstel)
                .map(|v| v.reden.clone())
                .filter(|r| !r.is_empty())
                .unwrap_or_else(|| "Goedgekeurd".into());
            let mut wissels = vec![statuswissel(
                &self.p,
                iri,
                Some(GESTELD),
                GOED,
                &ik,
                &reden,
                &commit,
            )];
            if let Some(b) = &v.versie.basis {
                wissels.push(statuswissel(
                    &self.p,
                    &self.p.versie(v.versie.soort, &v.versie.plek, b),
                    Some(GOED),
                    VERVALLEN,
                    &ik,
                    "Vervangen door een nieuwe versie",
                    &commit,
                ));
            }
            for (erbij, eraf) in wissels {
                p.nodig.extend(eraf.clone());
                p.erbij.extend(erbij);
                p.eraf.extend(eraf);
            }
        }
        self.ruim_op(
            st,
            &mut p,
            &grafen,
            |v| nieuw.contains(v),
            |v| vervangen.contains(v),
        );
        p.erbij
            .push(self.naam_van(wie, &l[0].1.versie.graaf(&self.p)));
        ontdubbel(&mut p.erbij);
        let doel = self.p.voorstel(voorstel);
        self.b
            .leg_vast(
                wie,
                &Handeling {
                    actie: "wiki.voorstel.goedkeuren",
                    soort: "KnowledgeProposal",
                    doel: &doel,
                    eigenaar: &maker,
                    reden: "Goedgekeurd",
                },
                &mutatie,
                &p,
            )
            .await?;
        Ok(p)
    }

    pub async fn wijs_af(
        &self,
        wie: &Wie,
        st: &Stand,
        voorstel: &str,
        keuze: Option<&[String]>,
        reden: &str,
    ) -> Uitkomst<()> {
        if reden.trim().is_empty() {
            return Err(Fout::new(422, "Geef eerst een reden."));
        }
        self.laat_vallen(
            wie,
            st,
            voorstel,
            keuze,
            reden,
            "wiki.voorstel.afwijzen",
            "",
        )
        .await
    }

    /// Wie een voorstel deed, volgens de geschiedenis die de database beschermt.
    pub fn maker(&self, st: &Stand, voorstel: &str) -> Option<String> {
        let iri = self.p.voorstel(voorstel);
        let v = st.versies.iter().find(|(_, v)| v.voorstel == iri)?.0;
        let wie = &st.wissel(v, GESTELD)?.wie;
        Some(wie.rsplit('/').next()?.to_string())
    }

    /// De voorsteller trekt zijn voorstel in. Wat de machine voorlegde, mag een redacteur vervangen door een eigen voorstel.
    pub async fn trek_in(
        &self,
        wie: &Wie,
        st: &Stand,
        voorstel: &str,
        reden: &str,
    ) -> Uitkomst<()> {
        let maker = self
            .maker(st, voorstel)
            .ok_or_else(|| Fout::new(404, "Dit voorstel bestaat niet."))?;
        let reden = Some(reden.trim())
            .filter(|r| !r.is_empty())
            .unwrap_or("Ingetrokken door de voorsteller");
        self.laat_vallen(
            wie,
            st,
            voorstel,
            None,
            reden,
            "wiki.voorstel.intrekken",
            &maker,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn laat_vallen(
        &self,
        wie: &Wie,
        st: &Stand,
        voorstel: &str,
        keuze: Option<&[String]>,
        reden: &str,
        actie: &str,
        eigenaar: &str,
    ) -> Uitkomst<()> {
        let l = self.wachtend(st, voorstel, keuze)?;
        for deel in l.chunks(WISSELS) {
            let mutatie = uuid::Uuid::now_v7().to_string();
            let mut p = Patch::default();
            for (iri, _) in deel {
                let (erbij, eraf) = statuswissel(
                    &self.p,
                    iri,
                    Some(GESTELD),
                    VERVALLEN,
                    &wie.iri(&self.p.tenant),
                    reden.trim(),
                    &commit_iri(&self.p.tenant, &mutatie),
                );
                p.nodig.extend(eraf.clone());
                p.erbij.extend(erbij);
                p.eraf.extend(eraf);
            }
            p.erbij
                .push(self.naam_van(wie, &deel[0].1.versie.graaf(&self.p)));
            let doel = self.p.voorstel(voorstel);
            self.b
                .leg_vast(
                    wie,
                    &Handeling {
                        actie,
                        soort: "KnowledgeProposal",
                        doel: &doel,
                        eigenaar,
                        reden: reden.trim(),
                    },
                    &mutatie,
                    &p,
                )
                .await?;
        }
        Ok(())
    }

    /// Een lezer mag niets schrijven. Daarom legt de dienst de melding vast, met de naam van de lezer erbij.
    pub async fn meld(
        &self,
        wie: &Wie,
        st: &Stand,
        over: &Onderwerp,
        opmerking: &str,
    ) -> Uitkomst<()> {
        let t = tekst::norm(opmerking);
        if t.is_empty() || t.chars().count() > 2000 {
            return Err(Fout::new(
                422,
                "Schrijf in hooguit 2000 tekens wat er niet klopt.",
            ));
        }
        let (doel, antwoord_op) = match over {
            Onderwerp::Zin(z) => {
                st.geldend(Soort::Zin, z)
                    .filter(|g| !g.versie.ingetrokken())
                    .ok_or_else(|| Fout::new(404, "Deze zin staat niet meer op de pagina."))?;
                (self.p.plek(Soort::Zin, z), None)
            }
            Onderwerp::Artikel(a) => {
                st.geldend(Soort::Kop, a)
                    .ok_or_else(|| Fout::new(404, "Dit artikel bestaat niet."))?;
                (self.p.plek(Soort::Kop, a), None)
            }
            Onderwerp::Antwoord(m) => {
                let m = st
                    .meldingen
                    .iter()
                    .find(|x| x.id == *m && x.antwoord_op.is_empty())
                    .ok_or_else(|| Fout::new(404, "Dit gesprek bestaat niet."))?;
                if m.gesloten {
                    return Err(Fout::new(
                        409,
                        "Dit gesprek is gesloten. Begin een nieuw gesprek.",
                    ));
                }
                let soort = if m.over == "artikel" {
                    Soort::Kop
                } else {
                    Soort::Zin
                };
                (self.p.plek(soort, &m.plek), Some(self.p.melding(&m.id)))
            }
        };
        let s = self.p.melding(&uuid::Uuid::now_v7().to_string());
        let mut f = Feiten::in_graaf(self.p.meldingen());
        f.iri(&s, format!("{RDF}type"), &format!("{IDOC}KnowledgeReport"))
            .iri(&s, format!("{IDOC}aboutPlace"), &doel)
            .lit(&s, format!("{IDOC}text"), &t)
            .iri(
                &s,
                format!("{PROV}wasAttributedTo"),
                &wie.iri(&self.p.tenant),
            )
            .lit(&s, format!("{IDOC}reporterName"), &wie.naam)
            .zet(&s, format!("{DCT}created"), Obj::Xsd(nu(), "dateTime"));
        if let Some(m) = antwoord_op {
            f.iri(&s, format!("{IDOC}replyTo"), &m);
        }
        self.b
            .leg_vast(
                &self.dienst,
                &Handeling {
                    actie: "wiki.melding.doen",
                    soort: "KnowledgeReport",
                    doel: &s,
                    eigenaar: &wie.id,
                    reden: "Melding van een lezer",
                },
                &uuid::Uuid::now_v7().to_string(),
                &Patch {
                    erbij: f.lijst,
                    ..Default::default()
                },
            )
            .await?;
        Ok(())
    }

    pub async fn sluit(&self, wie: &Wie, st: &Stand, melding: &str) -> Uitkomst<()> {
        if !st.meldingen.iter().any(|m| m.id == melding && !m.gesloten) {
            return Err(Fout::new(409, "Deze melding is al gesloten."));
        }
        let s = self.p.melding(melding);
        let mut f = Feiten::in_graaf(self.p.meldingen());
        f.zet(&s, format!("{IDOC}closedAt"), Obj::Xsd(nu(), "dateTime"))
            .iri(&s, format!("{IDOC}closedBy"), &wie.iri(&self.p.tenant));
        self.b
            .leg_vast(
                wie,
                &Handeling {
                    actie: "wiki.melding.sluiten",
                    soort: "KnowledgeReport",
                    doel: &s,
                    eigenaar: "",
                    reden: "Melding gesloten",
                },
                &uuid::Uuid::now_v7().to_string(),
                &Patch {
                    erbij: f.lijst,
                    ..Default::default()
                },
            )
            .await?;
        Ok(())
    }
}

/// Twee versies in één voorstel kunnen hetzelfde feit noemen, zoals het type van een plek. De database wil het één keer.
fn ontdubbel(l: &mut Vec<Feit>) {
    let mut gezien = BTreeSet::new();
    l.retain(|f| gezien.insert(format!("{}|{}|{}|{}", f.graaf, f.s, f.p, f.o.nt())));
}
