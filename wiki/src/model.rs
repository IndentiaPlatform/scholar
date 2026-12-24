//! Het model: vaste plekken met versies. Een zin, een artikelkop, een verband en een tegenspraak volgen dezelfde weg
//! van voorstel naar goedkeuring. De IRI van een versie draagt de sha256 van haar inhoud.

use crate::rdf::{Feiten, Obj, CITO, DCT, ID, IDOC, IGOV, PROV, RDF};
use crate::tekst::sha256;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;

pub const GESTELD: &str = "https://id.indentia.ai/governance/asset-status/_/proposed";
pub const GOED: &str = "https://id.indentia.ai/governance/asset-status/_/certified";
pub const VERVALLEN: &str = "https://id.indentia.ai/governance/asset-status/_/deprecated";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Soort {
    Kop,
    Zin,
    Verband,
    Tegenspraak,
}

impl Soort {
    pub const ALLE: [Soort; 4] = [Soort::Kop, Soort::Zin, Soort::Verband, Soort::Tegenspraak];
    fn pad(self) -> &'static str {
        match self {
            Soort::Kop => "knowledge-page",
            Soort::Zin => "knowledge-sentence",
            Soort::Verband => "knowledge-relation",
            Soort::Tegenspraak => "knowledge-conflict",
        }
    }
    pub fn klasse(self) -> &'static str {
        match self {
            Soort::Kop => "KnowledgePage",
            Soort::Zin => "KnowledgeSentence",
            Soort::Verband => "KnowledgeRelation",
            Soort::Tegenspraak => "KnowledgeConflict",
        }
    }
    fn naam(self) -> &'static str {
        match self {
            Soort::Kop => "kop",
            Soort::Zin => "zin",
            Soort::Verband => "verband",
            Soort::Tegenspraak => "tegenspraak",
        }
    }
}

/// Een letterlijk citaat bij een versie. `kant` is `voor` of, bij een tegenspraak, `tegen`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Steun {
    pub claim: String,
    #[serde(default = "voor")]
    pub kant: String,
}

fn voor() -> String {
    "voor".into()
}

pub fn steun(claims: &[String]) -> Vec<Steun> {
    claims
        .iter()
        .map(|c| Steun {
            claim: c.clone(),
            kant: voor(),
        })
        .collect()
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Versie {
    pub soort: Soort,
    /// De vaste plek, uniek binnen de kennisbank en de soort: `w5`, `netto-nul`.
    pub plek: String,
    /// Het artikel waar een kop of zin bij hoort.
    pub pagina: Option<String>,
    pub velden: BTreeMap<String, String>,
    pub steun: Vec<Steun>,
    /// De sha256 van de versie die gold toen dit werd geschreven.
    pub basis: Option<String>,
}

/// De velden van een versie en hun eigenschap in de graaf.
const VELDEN: [(&str, &str, &str); 24] = [
    ("titel", DCT, "title"),
    ("beschrijving", DCT, "description"),
    ("type", DCT, "type"),
    ("tekst", IDOC, "text"),
    ("sectie", IDOC, "sectionTitle"),
    ("sectieorde", IDOC, "sectionOrder"),
    ("orde", IDOC, "sentenceOrder"),
    ("telling", IDOC, "countKind"),
    ("reeks", IDOC, "countedFrom"),
    ("ingetrokken", IDOC, "withdrawnReason"),
    ("van", IDOC, "relationFrom"),
    ("verband", IDOC, "relationKind"),
    ("naar", IDOC, "relationTo"),
    ("vraag", IDOC, "conflictQuestion"),
    ("uitleg", IDOC, "conflictNote"),
    ("stand", IDOC, "conflictState"),
    ("label_voor", IDOC, "labelFor"),
    ("label_tegen", IDOC, "labelAgainst"),
    ("indeling", IDOC, "sectionLayout"),
    ("categorieen", IDOC, "categories"),
    ("andere_namen", IDOC, "alternativeNames"),
    ("vorm", IDOC, "blockForm"),
    ("eigen", IDOC, "editorial"),
    ("poging", IDOC, "attemptNumber"),
];
/// Hoe een zin op de pagina staat. Zonder vorm loopt zij door in de alinea ervoor.
pub const VORMEN_VAN_ZIN: [&str; 5] = ["alinea", "punt", "nummer", "tabelkop", "tabelrij"];
/// Een veld met meer waarden, zoals categorieën: met puntkomma's ertussen.
pub fn lijst_van(v: &str) -> Vec<String> {
    v.split(';')
        .map(|x| x.trim().to_string())
        .filter(|x| !x.is_empty())
        .collect()
}
fn eigenschap(veld: &str) -> Option<String> {
    VELDEN
        .iter()
        .find(|v| v.0 == veld)
        .map(|v| format!("{}{}", v.1, v.2))
}
pub fn is_veld(v: &str) -> bool {
    eigenschap(v).is_some()
}
fn veld_van(p: &str) -> Option<&'static str> {
    VELDEN
        .iter()
        .find(|v| p.strip_prefix(v.1) == Some(v.2))
        .map(|v| v.0)
}

#[derive(Clone, Debug)]
pub struct Plaats {
    pub tenant: String,
    pub kb: String,
}

impl Plaats {
    pub fn plek(&self, s: Soort, id: &str) -> String {
        format!("{IDOC}{}/{}/{}/{id}", s.pad(), self.tenant, self.kb)
    }
    pub fn versie(&self, s: Soort, id: &str, hash: &str) -> String {
        format!(
            "{IDOC}{}-version/{}/{}/{id}/{hash}",
            s.pad(),
            self.tenant,
            self.kb
        )
    }
    /// `(soort, plek, hash)` uit de IRI van een versie van deze kennisbank.
    pub fn ontleed(&self, iri: &str) -> Option<(Soort, String, String)> {
        Soort::ALLE.into_iter().find_map(|s| {
            let r = iri.strip_prefix(&format!(
                "{IDOC}{}-version/{}/{}/",
                s.pad(),
                self.tenant,
                self.kb
            ))?;
            let (id, hash) = r.split_once('/')?;
            (hash.len() == 64).then(|| (s, id.to_string(), hash.to_string()))
        })
    }
    pub fn voorstel(&self, id: &str) -> String {
        format!("{IDOC}knowledge-proposal/{}/{}/{id}", self.tenant, self.kb)
    }
    pub fn melding(&self, id: &str) -> String {
        format!("{IDOC}knowledge-report/{}/{}/{id}", self.tenant, self.kb)
    }
    pub fn categorie(&self, id: &str) -> String {
        format!("{IDOC}knowledge-category/{}/{}/{id}", self.tenant, self.kb)
    }
    pub fn kennisbank(&self) -> String {
        format!("{IDOC}knowledge-base/{}/{}", self.tenant, self.kb)
    }
    /// Eén graaf per artikel, zodat de database bij een goedkeuring alleen dat artikel hoeft na te lopen.
    pub fn graaf(&self, pagina: Option<&str>) -> String {
        format!(
            "{ID}sources/{}/kennisbank/{}/{}",
            self.tenant,
            self.kb,
            pagina.unwrap_or("_verbanden")
        )
    }
    pub fn bronnen(&self) -> String {
        format!("{ID}sources/{}/kennisbank-bronnen/{}", self.tenant, self.kb)
    }
    pub fn meldingen(&self) -> String {
        format!(
            "{ID}sources/{}/kennisbank-meldingen/{}",
            self.tenant, self.kb
        )
    }
    pub fn governance(&self) -> String {
        format!("{ID}sources/{}/governance", self.tenant)
    }
}

/// Het oordeel van de keurder over een versie. Het hoort niet bij de inhoud en telt dus niet mee in de hash.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Oordeel {
    pub oordeel: String,
    #[serde(default)]
    pub toelichting: String,
}

impl Oordeel {
    pub fn ongekeurd() -> Self {
        Oordeel {
            oordeel: "ongekeurd".into(),
            toelichting: String::new(),
        }
    }
    pub fn steunt(&self) -> bool {
        self.oordeel == "steunt"
    }
}

impl Versie {
    pub fn hash(&self) -> String {
        let steun: Vec<_> = self
            .steun
            .iter()
            .map(|s| json!([s.claim, s.kant]))
            .collect();
        sha256(
            &json!([
                self.soort.naam(),
                self.plek,
                self.pagina,
                self.velden,
                steun,
                self.basis
            ])
            .to_string(),
        )
    }
    pub fn veld(&self, v: &str) -> &str {
        self.velden.get(v).map(String::as_str).unwrap_or("")
    }
    pub fn ingetrokken(&self) -> bool {
        self.velden.contains_key("ingetrokken")
    }
    /// Tekst van de redactie zelf, zoals een inleidende zin of de kop van een tabel. Zij draagt geen citaat en dus geen getal.
    pub fn eigen(&self) -> bool {
        self.velden.contains_key("eigen")
    }
    pub fn claims(&self) -> Vec<String> {
        self.steun.iter().map(|s| s.claim.clone()).collect()
    }
    pub fn iri(&self, p: &Plaats) -> String {
        p.versie(self.soort, &self.plek, &self.hash())
    }
    pub fn plek_iri(&self, p: &Plaats) -> String {
        p.plek(self.soort, &self.plek)
    }
    pub fn graaf(&self, p: &Plaats) -> String {
        p.graaf(self.pagina.as_deref())
    }

    /// De feiten van deze versie. `citaat` geeft de IRI en de letterlijke tekst van een claim.
    pub fn feiten(
        &self,
        p: &Plaats,
        voorstel: &str,
        o: &Oordeel,
        keurder: &str,
        citaat: impl Fn(&str) -> (String, String),
    ) -> Feiten {
        let (v, plek) = (self.iri(p), self.plek_iri(p));
        let mut f = Feiten::in_graaf(self.graaf(p));
        f.iri(
            &plek,
            format!("{RDF}type"),
            &format!("{IDOC}{}", self.soort.klasse()),
        );
        f.iri(
            &v,
            format!("{RDF}type"),
            &format!("{IDOC}{}Version", self.soort.klasse()),
        );
        f.iri(&v, format!("{IDOC}versionOf"), &plek)
            .iri(&v, format!("{IDOC}proposedIn"), voorstel);
        if let Some(pagina) = &self.pagina {
            f.iri(
                &plek,
                format!("{IDOC}partOfPage"),
                &p.plek(Soort::Kop, pagina),
            );
        }
        for (veld, w) in &self.velden {
            f.lit(&v, eigenschap(veld).expect("bekend veld"), w);
        }
        if self.ingetrokken() {
            f.zet(
                &v,
                format!("{IDOC}withdrawn"),
                Obj::Xsd("true".into(), "boolean"),
            );
        }
        // De categorie is ook een knoop, zodat een query over de graaf artikelen per onderwerp vindt.
        for c in lijst_van(self.veld("categorieen")) {
            let k = p.categorie(&crate::schrijver::slak(&c));
            f.iri(&v, format!("{DCT}subject"), &k)
                .iri(
                    &k,
                    format!("{RDF}type"),
                    &format!("{IDOC}KnowledgeCategory"),
                )
                .lit(&k, format!("{DCT}title"), &c);
        }
        if let Some(b) = &self.basis {
            f.iri(
                &v,
                format!("{PROV}wasRevisionOf"),
                &p.versie(self.soort, &self.plek, b),
            );
        }
        if self.soort == Soort::Verband {
            let naar = |x: &str| p.plek(Soort::Kop, x);
            f.zet(
                &v,
                format!("{RDF}reifies"),
                Obj::Triple(
                    naar(self.veld("van")),
                    format!("{DCT}relation"),
                    naar(self.veld("naar")),
                ),
            );
        }
        for (i, s) in self.steun.iter().enumerate() {
            let (claim, tekst) = citaat(&s.claim);
            let iri = format!("{}/steun/{}", v, i + 1);
            f.iri(
                &iri,
                format!("{RDF}type"),
                &format!("{IDOC}KnowledgeSupport"),
            );
            f.zet(
                &iri,
                format!("{RDF}reifies"),
                Obj::Triple(
                    claim.clone(),
                    format!(
                        "{CITO}{}",
                        if s.kant == "tegen" {
                            "disputes"
                        } else {
                            "supports"
                        }
                    ),
                    v.clone(),
                ),
            );
            f.iri(&iri, format!("{IDOC}supportedVersion"), &v).iri(
                &iri,
                format!("{PROV}wasDerivedFrom"),
                &claim,
            );
            f.lit(&iri, format!("{IDOC}claimKey"), &s.claim)
                .lit(&iri, format!("{IDOC}side"), &s.kant)
                .getal(&iri, format!("{IDOC}supportOrder"), i as i64 + 1);
            f.lit(&iri, format!("{IDOC}quote"), &tekst);
        }
        if !self.steun.is_empty() {
            f.lit(&v, format!("{IDOC}verdict"), &o.oordeel);
            if o.oordeel != "ongekeurd" {
                f.iri(&v, format!("{IDOC}verdictBy"), keurder);
            }
            if !o.toelichting.is_empty() {
                f.lit(&v, format!("{IDOC}verdictNote"), &o.toelichting);
            }
        }
        f
    }
}

/// De statuswijziging zoals IndentiaDB haar eist (contract C1): wie, wanneer, waarom en in welke commit.
pub fn statuswissel(
    p: &Plaats,
    asset: &str,
    van: Option<&str>,
    naar: &str,
    wie: &str,
    reden: &str,
    commit: &str,
) -> (Vec<crate::rdf::Feit>, Vec<crate::rdf::Feit>) {
    let g = p.governance();
    let s = format!("{IGOV}status-change/{}/{}", p.tenant, uuid::Uuid::now_v7());
    let nu = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let mut f = Feiten::in_graaf(&g);
    f.iri(asset, format!("{IGOV}assetStatus"), naar);
    f.iri(&s, format!("{RDF}type"), &format!("{IGOV}StatusChange"))
        .iri(&s, format!("{IGOV}asset"), asset);
    if let Some(v) = van {
        f.iri(&s, format!("{IGOV}fromStatus"), v);
    }
    f.iri(&s, format!("{IGOV}toStatus"), naar)
        .iri(&s, format!("{IGOV}viaCommit"), commit)
        .lit(&s, format!("{IGOV}statusReason"), reden);
    f.zet(&s, format!("{PROV}atTime"), Obj::Xsd(nu, "dateTime"))
        .iri(&s, format!("{PROV}wasAssociatedWith"), wie);
    let mut eraf = Feiten::in_graaf(&g);
    if let Some(v) = van {
        eraf.iri(asset, format!("{IGOV}assetStatus"), v);
    }
    (f.lijst, eraf.lijst)
}

/// Een versie teruggelezen uit de graaf, met wat er niet in de hash zit.
#[derive(Clone, Debug)]
pub struct Gelezen {
    pub versie: Versie,
    /// De hash uit de IRI. Wijkt die af van `versie.hash()`, dan is er buiten de voordeur om geschreven.
    pub hash: String,
    pub voorstel: String,
    pub oordeel: Oordeel,
    pub gelezen_door: Vec<String>,
}

impl Gelezen {
    pub fn heel(&self) -> bool {
        self.versie.hash() == self.hash
    }
    /// Moet een beoordelaar dit zelf lezen? Wel als de keurder het citaat niet dekkend vond, en altijd bij eigen tekst.
    pub fn leesnodig(&self) -> bool {
        let v = &self.versie;
        !v.ingetrokken() && (v.eigen() || !v.steun.is_empty() && !self.oordeel.steunt())
    }

    /// Bouwt versies uit de losse eigenschappen van een graaf: subject naar (eigenschap, waarde).
    pub fn uit_graaf(
        p: &Plaats,
        eig: &BTreeMap<String, Vec<(String, String)>>,
    ) -> BTreeMap<String, Gelezen> {
        let mut uit = BTreeMap::new();
        for (iri, ps) in eig {
            let Some((soort, plek, hash)) = p.ontleed(iri) else {
                continue;
            };
            let een = |x: String| ps.iter().find(|(e, _)| *e == x).map(|(_, w)| w.clone());
            let mut velden = BTreeMap::new();
            for (e, w) in ps {
                if let Some(v) = veld_van(e) {
                    // Twee waarden voor één veld horen niet; samen geven ze een andere hash en dan valt het op.
                    velden
                        .entry(v.to_string())
                        .and_modify(|x: &mut String| {
                            x.push('\u{1}');
                            x.push_str(w)
                        })
                        .or_insert_with(|| w.clone());
                }
            }
            let plek_iri = p.plek(soort, &plek);
            let pagina = eig
                .get(&plek_iri)
                .and_then(|x| x.iter().find(|(e, _)| *e == format!("{IDOC}partOfPage")))
                .and_then(|(_, w)| w.rsplit('/').next().map(str::to_string));
            let mut steun: Vec<(i64, Steun)> = eig
                .iter()
                .filter(|(s, _)| {
                    s.strip_prefix(iri.as_str())
                        .is_some_and(|r| r.starts_with("/steun/"))
                })
                .map(|(_, ps)| {
                    let lees = |x: &str| {
                        ps.iter()
                            .find(|(e, _)| *e == format!("{IDOC}{x}"))
                            .map(|(_, w)| w.clone())
                            .unwrap_or_default()
                    };
                    (
                        lees("supportOrder").parse().unwrap_or(0),
                        Steun {
                            claim: lees("claimKey"),
                            kant: lees("side"),
                        },
                    )
                })
                .collect();
            steun.sort_by_key(|x| x.0);
            let basis = een(format!("{PROV}wasRevisionOf"))
                .and_then(|b| p.ontleed(&b))
                .map(|b| b.2);
            uit.insert(
                iri.clone(),
                Gelezen {
                    versie: Versie {
                        soort,
                        plek,
                        pagina,
                        velden,
                        steun: steun.into_iter().map(|x| x.1).collect(),
                        basis,
                    },
                    hash,
                    voorstel: een(format!("{IDOC}proposedIn")).unwrap_or_default(),
                    oordeel: Oordeel {
                        oordeel: een(format!("{IDOC}verdict"))
                            .unwrap_or_else(|| "ongekeurd".into()),
                        toelichting: een(format!("{IDOC}verdictNote")).unwrap_or_default(),
                    },
                    gelezen_door: ps
                        .iter()
                        .filter(|(e, _)| *e == format!("{IDOC}readBy"))
                        .map(|(_, w)| w.clone())
                        .collect(),
                },
            );
        }
        uit
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Een term die de code schrijft en de ontologie niet kent, valt anders pas op als iemand de graaf leest.
    #[test]
    fn de_ontologie_beschrijft_elke_eigen_term() {
        let ttl = include_str!("../ontologie/kennisbank.ttl");
        let bekend = |t: &str| {
            ttl.lines()
                .any(|l| l.starts_with(&format!("idoc:{t} a owl:")))
        };
        let mist: std::collections::BTreeSet<_> = [
            include_str!("model.rs"),
            include_str!("opslag.rs"),
            include_str!("besluit.rs"),
        ]
        .iter()
        .flat_map(|b| b.split("{IDOC}").skip(1))
        .map(|r| {
            r.chars()
                .take_while(char::is_ascii_alphanumeric)
                .collect::<String>()
        })
        .chain(
            VELDEN
                .iter()
                .filter(|v| v.1 == IDOC)
                .map(|v| v.2.to_string()),
        )
        // De eerste drie zijn delen van een IRI; een lege rest is een naam die de code later invult.
        .filter(|t| !["", "claim", "document", "knowledge"].contains(&t.as_str()) && !bekend(t))
        .collect();
        assert!(mist.is_empty(), "niet beschreven: {mist:?}");
    }

    fn plaats() -> Plaats {
        Plaats {
            tenant: "demo".into(),
            kb: "luchtvaart".into(),
        }
    }
    fn zin() -> Versie {
        Versie {
            soort: Soort::Zin,
            plek: "w5".into(),
            pagina: Some("waterstofvliegtuig".into()),
            velden: [
                ("tekst", "Dertig procent."),
                ("sectie", "Wat"),
                ("sectieorde", "1"),
                ("orde", "2"),
            ]
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .into(),
            steun: steun(&["ene".into()]),
            basis: Some("a".repeat(64)),
        }
    }
    fn terug(v: &Versie, wijzig: impl Fn(&mut BTreeMap<String, Vec<(String, String)>>)) -> Gelezen {
        let p = plaats();
        let f = v.feiten(
            &p,
            &p.voorstel("v1"),
            &Oordeel {
                oordeel: "steunt".into(),
                toelichting: String::new(),
            },
            "https://k",
            |c| {
                (
                    format!("https://claim/{c}"),
                    "een citaat dat lang genoeg is".into(),
                )
            },
        );
        let mut e: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
        for x in f.lijst {
            let w = match x.o {
                Obj::Iri(w) | Obj::Lit(w) | Obj::Xsd(w, _) => w,
                Obj::Triple(..) => continue,
            };
            e.entry(x.s).or_default().push((x.p, w));
        }
        wijzig(&mut e);
        Gelezen::uit_graaf(&p, &e)
            .remove(&v.iri(&p))
            .expect("versie staat in de graaf")
    }

    #[test]
    fn heen_en_terug_houdt_de_inhoud_en_de_hash() {
        let v = zin();
        let g = terug(&v, |_| ());
        assert_eq!(g.versie, v);
        assert!(g.heel() && g.oordeel.steunt());
    }

    #[test]
    fn een_wijziging_buiten_de_voordeur_om_valt_op() {
        let v = zin();
        let tekst = format!("{IDOC}text");
        let anders = terug(&v, |e| {
            for ps in e.values_mut() {
                for (p, w) in ps.iter_mut() {
                    if *p == tekst {
                        *w = "Negentig procent.".into()
                    }
                }
            }
        });
        assert!(!anders.heel());
        let erbij = terug(&v, |e| {
            e.get_mut(&v.iri(&plaats()))
                .unwrap()
                .push((tekst.clone(), "Nog een tekst.".into()))
        });
        assert!(!erbij.heel());
        let ander_citaat = terug(&v, |e| {
            for (s, ps) in e.iter_mut() {
                if s.contains("/steun/") {
                    for (p, w) in ps.iter_mut() {
                        if p.ends_with("claimKey") {
                            *w = "bij".into()
                        }
                    }
                }
            }
        });
        assert!(!ander_citaat.heel());
    }
}
