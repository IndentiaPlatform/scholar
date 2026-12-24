//! Een heel artikel in één keer bewerken. De schrijver stuurt het artikel zoals het moet worden, met bij elke bestaande zin
//! haar plek. Hieruit volgt het verschil met de wiki, per zin: alleen wat echt verandert, wordt een wijziging. Twee mensen die
//! aan verschillende zinnen werken, zitten elkaar dus niet in de weg. De bewerker in Scholar en een teruggebracht
//! OKF-bestand gaan allebei hier langs.

use crate::invoer::{Aanhaling, Nieuw};
use crate::model::{lijst_van, steun, Gelezen, Plaats, Soort, Versie, VORMEN_VAN_ZIN};
use crate::opslag::{Stand, Verzoek, Wijziging};
use crate::schrijver::{slak, Bronkast};
use crate::tekst::{getallen, norm};
use crate::{Fout, Uitkomst};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Eén zin, opsommingspunt of tabelrij zoals de schrijver die wil hebben.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Regel {
    /// De plek die de zin al had. Leeg is een nieuwe zin.
    #[serde(default)]
    pub plek: Option<String>,
    pub tekst: String,
    #[serde(default)]
    pub vorm: String,
    #[serde(default)]
    pub eigen: bool,
    #[serde(default)]
    pub claims: Vec<String>,
    /// Citaten die nog niet in de wiki staan.
    #[serde(default)]
    pub citaten: Vec<Aanhaling>,
    /// Waarom deze regel bij het inlezen van een bestand al niet kon.
    #[serde(skip)]
    pub fout: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Deel {
    /// De sleutel van een kop die er al was. Zo is een andere tekst boven dezelfde zinnen één wijziging.
    #[serde(default)]
    pub orde: Option<String>,
    #[serde(default)]
    pub kop: String,
    #[serde(default = "twee")]
    pub niveau: u8,
    #[serde(default)]
    pub regels: Vec<Regel>,
}
fn twee() -> u8 {
    2
}

/// Wat de schrijver voor zich had: de hash van de kop en van elke zin.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Basis {
    #[serde(default)]
    pub kop: Option<String>,
    #[serde(default)]
    pub zinnen: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Blad {
    #[serde(default)]
    pub id: Option<String>,
    pub titel: String,
    #[serde(default)]
    pub beschrijving: String,
    #[serde(default, rename = "type")]
    pub soort: String,
    #[serde(default)]
    pub categorieen: Vec<String>,
    #[serde(default)]
    pub andere_namen: Vec<String>,
    #[serde(default)]
    pub reden: String,
    #[serde(default)]
    pub basis: Basis,
    #[serde(default)]
    pub secties: Vec<Deel>,
    /// Alleen nakijken; er wordt niets vastgelegd.
    #[serde(default)]
    pub proef: bool,
    /// Het voorstel dat hierdoor vervalt: dan werkte de schrijver daaraan verder.
    #[serde(default)]
    pub vervangt: Option<String>,
    /// Haal het hele artikel weg.
    #[serde(default)]
    pub weg: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct Regeluitslag {
    pub ok: bool,
    /// `zelfde`, `nieuw`, `gewijzigd` of `verplaatst`.
    pub soort: &'static str,
    pub reden: String,
    pub cijfers: Vec<String>,
    /// De tekst van een ander die intussen op deze plek staat.
    pub nu: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Telling {
    pub nieuw: usize,
    pub gewijzigd: usize,
    pub verplaatst: usize,
    pub weg: usize,
    pub kop: bool,
}

pub struct Uitslag {
    pub id: String,
    pub verzoek: Option<Verzoek>,
    pub nieuw: Nieuw,
    /// Per ingestuurde regel, in dezelfde volgorde.
    pub regels: Vec<Regeluitslag>,
    /// Wat er aan titel, inleiding of koppen niet kan.
    pub kop: String,
    pub telling: Telling,
    /// Zinnen die de schrijver weghaalde en een ander intussen veranderde. Ze blijven staan.
    pub gebleven: Vec<String>,
}
impl Uitslag {
    pub fn goed(&self) -> bool {
        self.kop.is_empty() && self.regels.iter().all(|r| r.ok)
    }
}

/// De koppen van een artikel: sleutel, tekst en niveau, in de volgorde van de pagina.
pub type Koppen = Vec<(String, String, u8)>;

fn getal(s: &str) -> f64 {
    s.parse().unwrap_or(f64::MAX)
}

/// De indeling uit de kop van het artikel. Een sectie die er niet in staat maar wel zinnen heeft, komt erachter: een zin
/// valt dus nooit van de pagina omdat iemand anders tegelijk de koppen veranderde.
pub fn indeling(json: &str, secties: impl IntoIterator<Item = (String, String)>) -> Koppen {
    let mut gezien = BTreeSet::new();
    let mut uit: Koppen = serde_json::from_str::<Koppen>(json).unwrap_or_default();
    uit.retain(|k| gezien.insert(k.0.clone()));
    let mut los: Vec<(String, String)> = secties
        .into_iter()
        .filter(|s| gezien.insert(s.0.clone()))
        .collect();
    los.sort_by(|a, b| getal(&a.0).total_cmp(&getal(&b.0)));
    for (sleutel, kop) in los {
        if getal(&sleutel) == 0.0 {
            uit.insert(0, (sleutel, kop, 2));
        } else {
            uit.push((sleutel, kop, 2));
        }
    }
    uit
}

/// De sleutel van de sectie waar een zin in staat, en de kop die de zin zelf noemt.
pub fn sectie_van(g: &Gelezen) -> (String, String) {
    (
        g.versie.veld("sectieorde").to_string(),
        g.versie.veld("sectie").to_string(),
    )
}

/// De hoogste sleutel van een sectie. Wat de machine toevoegt, komt daarachter.
pub fn hoogste_sectie(st: &Stand, pagina: &str) -> f64 {
    let json = st
        .geldend(Soort::Kop, pagina)
        .map_or("", |k| k.versie.veld("indeling"));
    indeling(json, st.zinnen(pagina).into_iter().map(sectie_van))
        .iter()
        .map(|k| getal(&k.0))
        .filter(|x| *x < f64::MAX)
        .fold(0.0, f64::max)
}

pub fn plek() -> String {
    format!("z{}", &uuid::Uuid::now_v7().simple().to_string()[16..])
}

/// Welke getallen al oplopen en dus mogen blijven: de langste stijgende rij. De rest krijgt een nieuwe volgorde.
fn blijven(l: &[Option<f64>]) -> Vec<bool> {
    let (mut lengte, mut vorige) = (vec![0usize; l.len()], vec![None; l.len()]);
    let mut eind: Option<usize> = None;
    for i in 0..l.len() {
        let Some(x) = l[i].filter(|x| *x < f64::MAX) else {
            continue;
        };
        lengte[i] = 1;
        for j in 0..i {
            if l[j].is_some_and(|y| y < x) && lengte[j] > 0 && lengte[j] + 1 > lengte[i] {
                (lengte[i], vorige[i]) = (lengte[j] + 1, Some(j));
            }
        }
        if eind.is_none_or(|e| lengte[i] > lengte[e]) {
            eind = Some(i);
        }
    }
    let mut uit = vec![false; l.len()];
    while let Some(i) = eind {
        uit[i] = true;
        eind = vorige[i];
    }
    uit
}

/// Vult de gaten tussen getallen die blijven staan, zodat een verplaatste zin de andere niet raakt.
fn volgorde(l: &[Option<f64>]) -> Vec<f64> {
    let vast = blijven(l);
    let mut uit = vec![0.0; l.len()];
    let mut i = 0;
    let mut onder = 0.0;
    while i < l.len() {
        if vast[i] {
            onder = l[i].unwrap_or(onder);
            uit[i] = onder;
            i += 1;
            continue;
        }
        let tot = (i..l.len()).find(|j| vast[*j]).unwrap_or(l.len());
        let n = (tot - i) as f64;
        let boven = l.get(tot).copied().flatten();
        for (k, plek) in uit[i..tot].iter_mut().enumerate() {
            let s = (k + 1) as f64;
            *plek = boven.map_or(onder + s, |b| onder + (b - onder) * s / (n + 1.0));
        }
        i = tot;
    }
    uit
}

fn zelfde_citaten(a: &[String], b: &[String]) -> bool {
    a.iter().collect::<BTreeSet<_>>() == b.iter().collect::<BTreeSet<_>>()
}

/// Namen van categorieën en andere namen, zonder dubbele.
fn namen(l: &[String]) -> String {
    let mut gezien = BTreeSet::new();
    l.iter()
        .flat_map(|x| lijst_van(x))
        .map(|x| norm(&x).chars().take(80).collect::<String>())
        .filter(|x| !slak(x).is_empty() && gezien.insert(slak(x)))
        .take(12)
        .collect::<Vec<_>>()
        .join("; ")
}

/// Een sleutel voor een nieuwe kop, zo mogelijk tussen zijn buren in.
fn nieuwe_sleutel(vorige: f64, bezet: &BTreeSet<String>) -> String {
    let boven = bezet
        .iter()
        .map(|s| getal(s))
        .filter(|x| *x > vorige && *x < f64::MAX)
        .fold(f64::MAX, f64::min);
    let mut x = if boven == f64::MAX {
        vorige.floor() + 1.0
    } else {
        (vorige + boven) / 2.0
    };
    while bezet.contains(&x.to_string()) {
        x += 0.5;
    }
    x.to_string()
}

/// Alles van een artikel weghalen: de kop, de zinnen en de verbanden ermee.
fn haal_weg(st: &Stand, id: &str, kop: &Gelezen, reden: &str) -> Vec<Wijziging> {
    let verbanden = st
        .alles(Soort::Verband)
        .into_iter()
        .filter(|v| v.versie.veld("van") == id || v.versie.veld("naar") == id);
    std::iter::once(kop)
        .chain(st.zinnen(id))
        .chain(verbanden)
        .map(|g| weg(g, reden))
        .collect()
}
fn goed(soort: &'static str) -> Regeluitslag {
    Regeluitslag {
        ok: true,
        soort,
        reden: String::new(),
        cijfers: vec![],
        nu: None,
    }
}
fn af(
    reden: String,
    cijfers: Vec<String>,
    nu: Option<String>,
    soort: &'static str,
) -> Regeluitslag {
    Regeluitslag {
        ok: false,
        soort,
        reden,
        cijfers,
        nu,
    }
}
fn weg(g: &Gelezen, reden: &str) -> Wijziging {
    Wijziging {
        soort: g.versie.soort,
        plek: Some(g.versie.plek.clone()),
        pagina: None,
        velden: [("ingetrokken".to_string(), reden.to_string())].into(),
        steun: vec![],
        basis: Some(g.hash.clone()),
    }
}

/// Komt deze wijziging door de harde controles? Wat zij niet noemt, houdt de waarde die er staat.
pub fn keur_vorm(st: &Stand, w: &Wijziging) -> Result<(), (String, Vec<String>)> {
    let mut velden = w
        .plek
        .as_deref()
        .and_then(|p| st.geldend(w.soort, p))
        .map(|g| g.versie.velden.clone())
        .unwrap_or_default();
    velden.extend(w.velden.clone());
    velden.retain(|_, v| !v.is_empty());
    let v = Versie {
        soort: w.soort,
        plek: w.plek.clone().unwrap_or_default(),
        pagina: w.pagina.clone(),
        velden,
        steun: w.steun.clone(),
        basis: None,
    };
    match st.controleer(&v) {
        Ok(c) if c.ok => Ok(()),
        Ok(c) => Err((c.reden, c.cijfers)),
        Err(f) => Err((f.tekst, vec![])),
    }
}

/// Het verschil tussen wat de schrijver instuurt en wat er staat. `st` leert de nieuwe citaten kennen; er wordt niets geschreven.
pub fn verschil(st: &mut Stand, p: &Plaats, kast: &Bronkast, b: &Blad) -> Uitkomst<Uitslag> {
    let titel = norm(&b.titel);
    let id = slak(b.id.as_deref().unwrap_or(&titel));
    let oud_kop = st.geldend(Soort::Kop, &id).cloned();
    let kop = oud_kop.clone().filter(|k| !k.versie.ingetrokken());
    let mut u = Uitslag {
        id: id.clone(),
        verzoek: None,
        nieuw: Nieuw::default(),
        regels: vec![],
        kop: String::new(),
        telling: Telling::default(),
        gebleven: vec![],
    };
    if titel.is_empty() || id.is_empty() {
        u.kop = "Geef het artikel een titel.".into();
    } else if titel.chars().count() > 160 || b.beschrijving.chars().count() > 600 {
        u.kop = "De titel heeft hooguit 160 tekens en de samenvatting hooguit 600.".into();
    }
    if b.basis.kop.is_none() && kop.is_some() {
        return Err(Fout::new(
            409,
            "Er is al een artikel met deze titel. Bewerk dat artikel, of kies een andere titel.",
        ));
    }
    if b.basis.kop.is_some() && kop.is_none() {
        return Err(Fout::new(
            409,
            "Dit artikel is intussen weggehaald. Kopieer uw tekst en begin een nieuw artikel.",
        ));
    }
    let reden = Some(norm(&b.reden)).filter(|r| !r.is_empty());
    if b.weg {
        let k = kop.ok_or_else(|| Fout::new(404, "Dit artikel bestaat niet."))?;
        let reden =
            reden.ok_or_else(|| Fout::new(422, "Schrijf eerst waarom het artikel weg moet."))?;
        let ws = haal_weg(st, &id, &k, &reden);
        u.telling.weg = ws.iter().filter(|w| w.soort == Soort::Zin).count();
        u.telling.kop = true;
        u.verzoek = Some(Verzoek {
            aanleiding: "Artikel weghalen".into(),
            reden,
            soort: "mens".into(),
            wijzigingen: ws,
            citaten: vec![],
        });
        return Ok(u);
    }
    if b.secties.len() > 60 || b.secties.iter().map(|s| s.regels.len()).sum::<usize>() > 500 {
        return Err(Fout::new(
            422,
            "Dit artikel is te lang. Verdeel het over meer artikelen.",
        ));
    }

    let nu: BTreeMap<String, Gelezen> = st
        .zinnen(&id)
        .into_iter()
        .map(|g| (g.versie.plek.clone(), g.clone()))
        .collect();
    let oude_json = kop
        .as_ref()
        .map(|k| k.versie.veld("indeling").to_string())
        .unwrap_or_default();
    let bekend: BTreeSet<String> = indeling(&oude_json, nu.values().map(sectie_van))
        .into_iter()
        .map(|k| k.0)
        .collect();

    // Elke sectie een sleutel. Wat er al was houdt de zijne, zodat de zinnen eronder niet mee hoeven te veranderen.
    let koppen: Vec<String> = b.secties.iter().map(|d| norm(&d.kop)).collect();
    let mut bezet = bekend.clone();
    let mut gebruikt = BTreeSet::new();
    let mut sleutels: Vec<Option<String>> = b
        .secties
        .iter()
        .map(|d| {
            d.orde
                .clone()
                .filter(|o| bekend.contains(o) && gebruikt.insert(o.clone()))
        })
        .collect();
    let mut vorige = 0.0;
    for i in 0..sleutels.len() {
        let s = sleutels[i].clone().unwrap_or_else(|| {
            if i == 0 && koppen[0].is_empty() && !bezet.contains("0") {
                "0".into()
            } else {
                nieuwe_sleutel(vorige, &bezet)
            }
        });
        bezet.insert(s.clone());
        vorige = Some(getal(&s)).filter(|x| *x < f64::MAX).unwrap_or(vorige);
        sleutels[i] = Some(s);
        if koppen[i].is_empty() && i > 0 {
            u.kop = "Een kop is leeg.".into();
        }
    }
    let sleutels: Vec<String> = sleutels.into_iter().flatten().collect();

    let mut gezien: BTreeSet<String> = BTreeSet::new();
    let mut ws: Vec<Wijziging> = Vec::new();
    let mut gebruikte_claims: Vec<String> = Vec::new();
    for (i, d) in b.secties.iter().enumerate() {
        let sleutel = &sleutels[i];
        // Een plek die twee keer voorkomt is een gekopieerde zin; de tweede is nieuw.
        let plekken: Vec<Option<String>> = d
            .regels
            .iter()
            .map(|r| r.plek.clone().filter(|p| gezien.insert(p.clone())))
            .collect();
        let oud: Vec<Option<&Gelezen>> = plekken
            .iter()
            .map(|p| p.as_ref().and_then(|p| nu.get(p)))
            .collect();
        let ordes = volgorde(
            &oud.iter()
                .map(|g| {
                    g.filter(|g| g.versie.veld("sectieorde") == sleutel)
                        .map(|g| getal(g.versie.veld("orde")))
                })
                .collect::<Vec<_>>(),
        );
        for (n, r) in d.regels.iter().enumerate() {
            let tekst = norm(&r.tekst);
            let vorm = r.vorm.trim().to_string();
            let soort = if plekken[n].is_some() {
                "gewijzigd"
            } else {
                "nieuw"
            };
            // Eerst de citaten: bekende van de wiki, en nieuwe die de motor zelf in de publicatie opzoekt.
            let mut claims: Vec<String> = Vec::new();
            let mut fout = r.fout.clone();
            for c in &r.claims {
                if !st.claims.contains_key(c) {
                    fout =
                        Some("Dit citaat staat niet meer in de wiki. Zoek het opnieuw op.".into());
                } else if !claims.contains(c) {
                    claims.push(c.clone());
                }
            }
            for a in r.citaten.iter().take(8) {
                match u.nieuw.claim(st, kast, a) {
                    Ok(c) if !claims.contains(&c.id) => claims.push(c.id),
                    Ok(_) => {}
                    Err(f) => fout = Some(f.tekst),
                }
            }
            if fout.is_none() && !vorm.is_empty() && !VORMEN_VAN_ZIN.contains(&vorm.as_str()) {
                fout = Some("Deze opmaak kent de wiki niet.".into());
            }
            if fout.is_none() && tekst.chars().count() > 2000 {
                fout = Some("Deze zin is langer dan 2000 tekens. Knip haar in tweeën.".into());
            }
            if fout.is_none() && r.eigen && !claims.is_empty() {
                fout = Some("Eigen tekst draagt geen citaat. Kies een van de twee.".into());
            }
            if let Some(reden) = fout {
                u.regels.push(af(reden, vec![], None, soort));
                continue;
            }
            gebruikte_claims.extend(claims.iter().cloned());
            let gelijk = |v: &Versie| {
                (v.veld("tekst") == tekst || st.ingevuld(v) == tekst)
                    && zelfde_citaten(&v.claims(), &claims)
                    && v.eigen() == r.eigen
            };
            let toen = plekken[n].as_ref().and_then(|p| b.basis.zinnen.get(p));
            let versie_toen = plekken[n].as_ref().zip(toen).and_then(|(plek, h)| {
                st.versies
                    .get(&p.versie(Soort::Zin, plek, h))
                    .map(|g| g.versie.clone())
            });
            let ongemoeid = versie_toen.as_ref().is_some_and(&gelijk);
            match oud[n] {
                // Iemand anders was hier intussen. Raakte de schrijver de zin zelf niet aan, dan blijft de nieuwe tekst staan.
                Some(g) if toen != Some(&g.hash) => {
                    if ongemoeid {
                        u.regels.push(goed("zelfde"));
                    } else {
                        let t = st.ingevuld(&g.versie);
                        u.regels.push(af(
                            "Iemand anders veranderde deze zin terwijl u bezig was.".into(),
                            vec![],
                            Some(t),
                            soort,
                        ));
                    }
                    continue;
                }
                None if toen.is_some() => {
                    if ongemoeid {
                        u.regels.push(goed("zelfde"));
                    } else {
                        u.regels.push(af(
                            "Iemand anders haalde deze zin weg terwijl u bezig was.".into(),
                            vec![],
                            Some(String::new()),
                            soort,
                        ));
                    }
                    continue;
                }
                _ => {}
            }
            let plaats = [
                ("sectie", koppen[i].clone()),
                ("sectieorde", sleutel.clone()),
                ("orde", ordes[n].to_string()),
            ];
            if let Some(g) = oud[n] {
                let v = &g.versie;
                let inhoud = !gelijk(v);
                if inhoud && !v.veld("reeks").is_empty() {
                    u.regels.push(af(
                        "Een getelde zin verandert u niet met de hand.".into(),
                        vec![],
                        None,
                        soort,
                    ));
                    continue;
                }
                let mut velden: BTreeMap<String, String> = BTreeMap::new();
                if inhoud {
                    velden.insert("tekst".into(), tekst);
                    velden.insert("eigen".into(), if r.eigen { "ja" } else { "" }.into());
                }
                // De eerste zin onder een kop begint altijd een alinea, ook als dat er niet bij staat.
                let gewoon = |v: &str| {
                    if n == 0 && v.is_empty() {
                        "alinea".into()
                    } else {
                        v.to_string()
                    }
                };
                if gewoon(v.veld("vorm")) != gewoon(&vorm) {
                    velden.insert("vorm".into(), vorm);
                }
                if v.veld("sectieorde") != sleutel || getal(v.veld("orde")) != ordes[n] {
                    velden.extend(plaats.map(|(k, w)| (k.to_string(), w)));
                }
                if velden.is_empty() {
                    u.regels.push(goed("zelfde"));
                    continue;
                }
                let w = Wijziging {
                    soort: Soort::Zin,
                    plek: plekken[n].clone(),
                    pagina: None,
                    velden,
                    steun: if zelfde_citaten(&v.claims(), &claims) {
                        v.steun.clone()
                    } else {
                        steun(&claims)
                    },
                    basis: Some(g.hash.clone()),
                };
                if inhoud {
                    if let Err((reden, cijfers)) = keur_vorm(st, &w) {
                        u.regels.push(af(reden, cijfers, None, soort));
                        continue;
                    }
                    u.telling.gewijzigd += 1;
                    u.regels.push(goed("gewijzigd"));
                } else {
                    u.telling.verplaatst += 1;
                    u.regels.push(goed("verplaatst"));
                }
                ws.push(w);
                continue;
            }
            let mut velden: BTreeMap<String, String> =
                plaats.map(|(k, w)| (k.to_string(), w)).into();
            velden.insert("tekst".into(), tekst);
            if !vorm.is_empty() {
                velden.insert("vorm".into(), vorm);
            }
            if r.eigen {
                velden.insert("eigen".into(), "ja".into());
            }
            let w = Wijziging {
                soort: Soort::Zin,
                plek: Some(plek()),
                pagina: Some(id.clone()),
                velden,
                steun: steun(&claims),
                basis: None,
            };
            match keur_vorm(st, &w) {
                Ok(()) => {
                    u.telling.nieuw += 1;
                    u.regels.push(goed("nieuw"));
                    ws.push(w);
                }
                Err((reden, cijfers)) => u.regels.push(af(reden, cijfers, None, "nieuw")),
            }
        }
    }

    // Wat de schrijver voor zich had en niet meer instuurt, gaat weg. Wat een ander er intussen bij zette, blijft.
    let waarom = reden
        .clone()
        .unwrap_or_else(|| "Weggehaald bij het bewerken van het artikel".into());
    for (plek, hash) in &b.basis.zinnen {
        match nu.get(plek) {
            Some(g) if !gezien.contains(plek) && g.hash == *hash => {
                u.telling.weg += 1;
                ws.push(weg(g, &waarom));
            }
            Some(g) if !gezien.contains(plek) => u.gebleven.push(st.ingevuld(&g.versie)),
            _ => {}
        }
    }
    // Zo staan de zinnen erbij als dit voorstel erdoor komt: per zin haar sleutel en de kop die zij zelf noemt.
    let mut straks: BTreeMap<&String, (String, String)> =
        nu.iter().map(|(plek, g)| (plek, sectie_van(g))).collect();
    for w in &ws {
        let Some(plek) = &w.plek else { continue };
        if w.velden.contains_key("ingetrokken") {
            straks.remove(plek);
        } else if let Some(s) = w.velden.get("sectieorde") {
            straks.insert(
                plek,
                (
                    s.clone(),
                    w.velden.get("sectie").cloned().unwrap_or_default(),
                ),
            );
        }
    }
    let gewenst: Koppen = b
        .secties
        .iter()
        .enumerate()
        .filter(|(i, d)| !(koppen[*i].is_empty() && d.regels.is_empty()))
        .map(|(i, d)| (sleutels[i].clone(), koppen[i].clone(), d.niveau.clamp(2, 3)))
        .collect();
    // Volgt deze indeling al uit de zinnen, dan hoeft de kop van het artikel niet te veranderen.
    let vanzelf: Koppen = indeling(&oude_json, straks.values().cloned())
        .into_iter()
        .filter(|k| gewenst.iter().any(|g| g.0 == k.0) || !straks.values().any(|s| s.0 == k.0))
        .collect();
    let in_json: BTreeSet<String> = indeling(&oude_json, []).into_iter().map(|k| k.0).collect();
    let eenduidig = straks.values().all(|(sleutel, kop)| {
        in_json.contains(sleutel)
            || gewenst
                .iter()
                .find(|g| g.0 == *sleutel)
                .is_none_or(|g| g.1 == *kop)
    });
    let json = if vanzelf == gewenst && eenduidig {
        oude_json.clone()
    } else {
        serde_json::to_string(&gewenst).unwrap_or_default()
    };

    let beschrijving = norm(&b.beschrijving);
    let nieuwe_tekst = kop
        .as_ref()
        .is_none_or(|k| k.versie.veld("beschrijving") != beschrijving);
    if let (true, Ok(bewijs)) = (nieuwe_tekst, st.bewijs(&gebruikte_claims)) {
        let mag: BTreeSet<String> = bewijs
            .iter()
            .flat_map(|x| {
                [
                    getallen(x.citaat),
                    getallen(x.titel),
                    vec![x.jaar.to_string()],
                ]
                .concat()
            })
            .chain(getallen(&titel))
            .collect();
        let vreemd: BTreeSet<String> = getallen(&beschrijving)
            .into_iter()
            .filter(|g| !mag.contains(g))
            .collect();
        if !vreemd.is_empty() && u.kop.is_empty() {
            u.kop = format!(
                "{} in de samenvatting staat in geen enkel citaat van dit artikel.",
                vreemd.into_iter().collect::<Vec<_>>().join(" en ")
            );
        }
    }
    let velden: BTreeMap<String, String> = [
        ("titel", titel),
        ("beschrijving", beschrijving),
        (
            "type",
            Some(norm(&b.soort))
                .filter(|x| !x.is_empty())
                .unwrap_or_else(|| "Begrip".into()),
        ),
        ("categorieen", namen(&b.categorieen)),
        ("andere_namen", namen(&b.andere_namen)),
        ("indeling", json),
    ]
    .map(|(k, v)| (k.to_string(), v))
    .into();
    let anders: BTreeMap<String, String> = velden
        .into_iter()
        .filter(|(k, v)| kop.as_ref().map_or("", |g| g.versie.veld(k)) != v)
        .collect();
    if !anders.is_empty() {
        u.telling.kop = true;
        if kop.as_ref().map(|k| &k.hash) != b.basis.kop.as_ref() && u.kop.is_empty() {
            u.kop = "Iemand anders veranderde intussen de titel, de samenvatting of de koppen. Open het artikel opnieuw; uw concept blijft bewaard.".into();
        }
        let mut velden = anders;
        if kop.is_none() && oud_kop.is_some() {
            // Het artikel was weggehaald en komt terug.
            velden.insert("ingetrokken".into(), String::new());
        }
        ws.insert(
            0,
            Wijziging {
                soort: Soort::Kop,
                plek: Some(id.clone()),
                pagina: None,
                velden,
                steun: vec![],
                basis: oud_kop.map(|k| k.hash),
            },
        );
    }
    if ws.len() > 200 {
        return Err(Fout::new(422, format!("Dit zijn {} wijzigingen. Leg er hooguit 200 tegelijk voor, dan kan een beoordelaar ze nog lezen.", ws.len())));
    }
    if !ws.is_empty() {
        let t = &u.telling;
        u.verzoek = Some(Verzoek {
            aanleiding: match (kop.is_none(), t.nieuw + t.gewijzigd + t.weg) {
                (true, _) => "Nieuw artikel",
                (_, 0) => "Andere indeling",
                _ => "Artikel bewerkt",
            }
            .into(),
            reden: reden.unwrap_or_default(),
            soort: "mens".into(),
            wijzigingen: ws,
            citaten: vec![],
        });
    }
    Ok(u)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::besluit::{Besluiter, Wie};
    use crate::blik::Pagina;
    use crate::ig::Ig;
    use crate::invoer::okf;
    use crate::model::{Oordeel, GESTELD, GOED, VERVALLEN};
    use crate::okf::bundel;
    use crate::opslag::{Claim, Opslag, Werk, Wissel};

    fn opslag() -> Opslag {
        let dienst = Wie {
            id: "wiki-dienst".into(),
            naam: "Wiki".into(),
            rollen: vec![],
            mens: false,
            token: String::new(),
        };
        Opslag {
            p: Plaats {
                tenant: "demo".into(),
                kb: "proef".into(),
            },
            b: Besluiter::new(Ig::new("http://x"), "http://x", String::new(), "demo"),
            dienst,
        }
    }
    fn stand() -> Stand {
        let mut st = Stand::default();
        st.werken.insert(
            "nlr".into(),
            Werk {
                id: "nlr".into(),
                instituut: "NLR".into(),
                titel: "Rapport".into(),
                jaar: 2025,
                url: "https://example.org/r".into(),
                ..Default::default()
            },
        );
        for (id, citaat) in [
            ("ene", "uses 30% less energy on average"),
            ("net", "Emissions fall by 90% net in 2050."),
        ] {
            st.claims.insert(
                id.into(),
                Claim {
                    id: id.into(),
                    iri: format!("https://id.indentia.ai/document/claim/_/scholar/{id}"),
                    werk: "nlr".into(),
                    pagina: 1,
                    citaat: citaat.into(),
                    groep: "nlr".into(),
                    ..Default::default()
                },
            );
        }
        st
    }
    fn r(tekst: &str, vorm: &str, claims: &[&str]) -> Regel {
        Regel {
            tekst: tekst.into(),
            vorm: vorm.into(),
            eigen: claims.is_empty(),
            claims: claims.iter().map(|c| c.to_string()).collect(),
            ..Default::default()
        }
    }
    fn deel(kop: &str, niveau: u8, regels: Vec<Regel>) -> Deel {
        Deel {
            orde: None,
            kop: kop.into(),
            niveau,
            regels,
        }
    }
    fn blad() -> Blad {
        Blad {
            id: None,
            titel: "Netto nul".into(),
            beschrijving: "Over 90 procent minder.".into(),
            soort: String::new(),
            categorieen: vec!["Klimaat".into(), "Luchtvaart; klimaat".into()],
            andere_namen: vec!["Net zero".into()],
            reden: "Nieuw".into(),
            basis: Basis::default(),
            secties: vec![
                deel("", 2, vec![r("Een inleiding.", "", &["ene"])]),
                deel(
                    "Wat",
                    2,
                    vec![
                        r("Drie dingen tellen:", "", &[]),
                        r("30 procent minder", "punt", &["ene"]),
                        r("90 procent netto", "punt", &["net"]),
                        r("Daarna nog een alinea.", "alinea", &["net"]),
                        r("Die loopt door over [vliegen](vliegen).", "", &["ene"]),
                    ],
                ),
                deel(
                    "Cijfers",
                    3,
                    vec![
                        r("Jaar | Daling", "tabelkop", &[]),
                        r("2050 | 90", "tabelrij", &["net"]),
                    ],
                ),
                deel(
                    "Hoe",
                    2,
                    vec![
                        r("Zo.", "nummer", &["ene"]),
                        r("En zo.", "nummer", &["net"]),
                    ],
                ),
            ],
            proef: false,
            vervangt: None,
            weg: false,
        }
    }
    /// Doet wat voorstellen en goedkeuren samen doen, zonder database.
    fn zet(o: &Opslag, st: &mut Stand, v: &Verzoek, nr: usize) {
        let vs = o
            .versies(st, v)
            .expect("elke wijziging komt door de controles");
        zet_versies(o, st, vs, nr, GOED);
    }
    fn zet_versies(o: &Opslag, st: &mut Stand, vs: Vec<Versie>, nr: usize, status: &str) {
        let op = format!("2026-12-23T{:02}:00:00Z", nr);
        for v in vs {
            let iri = v.iri(&o.p);
            if let (Some(b), true) = (&v.basis, status == GOED) {
                st.status
                    .insert(o.p.versie(v.soort, &v.plek, b), VERVALLEN.into());
            }
            st.status.insert(iri.clone(), status.into());
            let mut soorten = vec![(GESTELD, "rob")];
            if status == GOED {
                soorten.push((GOED, "bea"));
            }
            for (naar, wie) in soorten {
                st.wissels.push(Wissel {
                    versie: iri.clone(),
                    naar: naar.into(),
                    reden: "x".into(),
                    op: op.clone(),
                    wie: wie.into(),
                });
            }
            let hash = v.hash();
            st.versies.insert(
                iri,
                Gelezen {
                    versie: v,
                    hash,
                    voorstel: o.p.voorstel(&format!("v{nr}")),
                    oordeel: Oordeel::ongekeurd(),
                    gelezen_door: vec![],
                },
            );
        }
    }
    fn doe(o: &Opslag, st: &Stand, b: &Blad) -> Uitslag {
        verschil(&mut st.clone(), &o.p, &Bronkast::default(), b).expect("geen harde fout")
    }
    /// Wat de bewerker terugstuurt als de schrijver niets aanraakt.
    fn blad_van(p: &Pagina) -> Blad {
        Blad {
            id: Some(p.id.clone()),
            titel: p.titel.clone(),
            beschrijving: p.beschrijving.clone(),
            soort: p.soort.clone(),
            categorieen: p.categorieen.clone(),
            andere_namen: p.andere_namen.clone(),
            basis: Basis {
                kop: Some(p.hash.clone()),
                zinnen: p.zinnen().map(|z| (z.id.clone(), z.hash.clone())).collect(),
            },
            secties: p
                .secties
                .iter()
                .map(|s| Deel {
                    orde: Some(s.orde.clone()),
                    kop: s.kop.clone(),
                    niveau: s.niveau,
                    regels: s
                        .zinnen
                        .iter()
                        .map(|z| Regel {
                            plek: Some(z.id.clone()),
                            tekst: z.tekst.clone(),
                            vorm: z.vorm.clone(),
                            eigen: z.eigen,
                            claims: z.claims.clone(),
                            ..Default::default()
                        })
                        .collect(),
                })
                .collect(),
            ..blad()
        }
    }
    fn begin() -> (Opslag, Stand, Blad) {
        let (o, mut st) = (opslag(), stand());
        let u = doe(&o, &st, &blad());
        assert!(u.goed(), "{:?} {}", u.regels, u.kop);
        zet(&o, &mut st, &u.verzoek.unwrap(), 1);
        let b = blad_van(&st.paginas(&o)[0]);
        (o, st, b)
    }
    fn koppen(st: &Stand, o: &Opslag) -> Vec<(String, u8, usize)> {
        st.paginas(o)[0]
            .secties
            .iter()
            .map(|s| (s.kop.clone(), s.niveau, s.zinnen.len()))
            .collect()
    }
    fn telling(u: &Uitslag) -> (usize, usize, usize, usize, bool) {
        let t = &u.telling;
        (t.nieuw, t.gewijzigd, t.verplaatst, t.weg, t.kop)
    }

    #[test]
    fn een_nieuw_artikel_komt_terug_zoals_het_is_geschreven() {
        let (o, st, b) = begin();
        let p = &st.paginas(&o)[0];
        assert_eq!((p.id.as_str(), p.soort.as_str()), ("netto-nul", "Begrip"));
        assert_eq!(p.categorieen, ["Klimaat", "Luchtvaart"]);
        assert_eq!(
            koppen(&st, &o),
            [
                ("".to_string(), 2, 1),
                ("Wat".into(), 2, 5),
                ("Cijfers".into(), 3, 2),
                ("Hoe".into(), 2, 2)
            ]
        );
        assert_eq!(p.secties[1].zinnen[1].vorm, "punt");
        assert_eq!(p.secties[1].zinnen[0].stand, "eigen");
        // Ongewijzigd terugsturen is geen voorstel.
        let u = doe(&o, &st, &b);
        assert!(u.verzoek.is_none() && u.regels.iter().all(|x| x.soort == "zelfde"));
    }

    #[test]
    fn alleen_wat_verandert_wordt_een_wijziging() {
        let (o, mut st, b) = begin();
        let mut x = b.clone();
        x.secties[1]
            .regels
            .insert(2, r("Er nog bij.", "punt", &["ene"]));
        let u = doe(&o, &st, &x);
        assert_eq!(
            telling(&u),
            (1, 0, 0, 0, false),
            "een zin ertussen raakt de rest niet"
        );
        zet(&o, &mut st, &u.verzoek.unwrap(), 2);
        let teksten: Vec<String> = st.paginas(&o)[0].secties[1]
            .zinnen
            .iter()
            .map(|z| z.tekst.clone())
            .collect();
        assert_eq!(teksten[2], "Er nog bij.");

        let mut x = b.clone();
        let z = x.secties[3].regels.remove(0);
        x.secties[1].regels.push(z);
        assert_eq!(
            telling(&doe(&o, &st, &x)),
            (0, 0, 1, 0, false),
            "verplaatsen"
        );

        let mut x = b.clone();
        x.secties[1].kop = "Wat is het".into();
        let u = doe(&o, &st, &x);
        assert_eq!(
            telling(&u),
            (0, 0, 0, 0, true),
            "een andere kop is één wijziging"
        );
        zet(&o, &mut st, &u.verzoek.unwrap(), 3);
        assert_eq!(koppen(&st, &o)[1].0, "Wat is het");

        let mut x = blad_van(&st.paginas(&o)[0]);
        x.secties.swap(1, 3);
        let u = doe(&o, &st, &x);
        assert_eq!(telling(&u), (0, 0, 0, 0, true), "secties omwisselen ook");
        zet(&o, &mut st, &u.verzoek.unwrap(), 4);
        let k: Vec<String> = koppen(&st, &o).into_iter().map(|k| k.0).collect();
        assert_eq!(k, ["", "Hoe", "Cijfers", "Wat is het"]);

        let mut x = blad_van(&st.paginas(&o)[0]);
        x.secties
            .insert(2, deel("Ertussen", 2, vec![r("Nieuw hier.", "", &["net"])]));
        let u = doe(&o, &st, &x);
        assert_eq!(telling(&u), (1, 0, 0, 0, true));
        zet(&o, &mut st, &u.verzoek.unwrap(), 5);
        assert_eq!(koppen(&st, &o)[2], ("Ertussen".into(), 2, 1));

        let mut x = blad_van(&st.paginas(&o)[0]);
        x.secties[0].regels.clear();
        x.secties.remove(4);
        let u = doe(&o, &st, &x);
        assert_eq!(telling(&u), (0, 0, 0, 7, true), "een sectie weg");
        zet(&o, &mut st, &u.verzoek.unwrap(), 6);
        assert_eq!(koppen(&st, &o).len(), 3);
        assert!(doe(&o, &st, &blad_van(&st.paginas(&o)[0]))
            .verzoek
            .is_none());
    }

    #[test]
    fn twee_mensen_tegelijk() {
        let (o, mut st, b) = begin();
        let mut een = b.clone();
        een.secties[1].regels[3].tekst = "Eerste schreef dit.".into();
        let v = doe(&o, &st, &een).verzoek.unwrap();
        zet(&o, &mut st, &v, 2);
        // Een ander deel van het artikel: geen last van elkaar, en de zin van de eerste blijft staan.
        let mut twee = b.clone();
        twee.secties[3].regels[0].tekst = "Tweede schreef dit.".into();
        let u = doe(&o, &st, &twee);
        assert!(u.goed());
        assert_eq!(telling(&u), (0, 1, 0, 0, false));
        zet(&o, &mut st, &u.verzoek.unwrap(), 3);
        let alles: Vec<String> = st.paginas(&o)[0]
            .zinnen()
            .map(|z| z.tekst.clone())
            .collect();
        assert!(
            alles.contains(&"Eerste schreef dit.".into())
                && alles.contains(&"Tweede schreef dit.".into())
        );
        // Dezelfde zin: de schrijver ziet wat er nu staat.
        let mut drie = b.clone();
        drie.secties[1].regels[3].tekst = "Derde ook.".into();
        let u = doe(&o, &st, &drie);
        let fout = u.regels.iter().find(|x| !x.ok).unwrap();
        assert_eq!(fout.nu.as_deref(), Some("Eerste schreef dit."));
        // Weghalen wat een ander net veranderde, gebeurt niet stilletjes.
        let mut vier = b.clone();
        vier.secties[1].regels.remove(3);
        let u = doe(&o, &st, &vier);
        assert_eq!(u.gebleven, ["Eerste schreef dit."]);
        assert_eq!(u.telling.weg, 0);
        // Een ander veranderde de kop: alleen wie zelf de kop aanraakt, merkt dat.
        let mut kop = blad_van(&st.paginas(&o)[0]);
        kop.titel = "Netto nul in 2050".into();
        let v = doe(&o, &st, &kop).verzoek.unwrap();
        zet(&o, &mut st, &v, 4);
        let mut vijf = b.clone();
        vijf.beschrijving = "Anders.".into();
        assert!(doe(&o, &st, &vijf).kop.contains("Iemand anders"));
    }

    #[test]
    fn wat_niet_kan_krijgt_een_reden() {
        let (o, st, b) = begin();
        let mut x = b.clone();
        x.secties[1].regels[0].tekst = "Dat zijn er 3.".into();
        x.secties[1].regels[1].tekst = "31 procent minder".into();
        x.secties[1].regels.push(Regel {
            eigen: false,
            ..r("Zonder bron.", "", &[])
        });
        x.secties[1].regels.push(r("Onbekend.", "", &["weg"]));
        x.beschrijving = "Over 95 procent.".into();
        let u = doe(&o, &st, &x);
        let redenen: Vec<&str> = u
            .regels
            .iter()
            .filter(|x| !x.ok)
            .map(|x| x.reden.as_str())
            .collect();
        assert_eq!(redenen.len(), 4, "{redenen:?}");
        assert!(redenen[0].contains("Eigen tekst noemt geen getallen"));
        assert_eq!(u.regels[2].cijfers, ["31"]);
        assert!(redenen[2].contains("geen citaat"));
        assert!(u.kop.contains("95"));
        assert!(!u.goed());
        // Een bestaande titel nog een keer aanmaken kan niet.
        assert_eq!(
            verschil(&mut st.clone(), &o.p, &Bronkast::default(), &blad())
                .err()
                .unwrap()
                .status,
            409
        );
    }

    #[test]
    fn weghalen_en_terughalen() {
        let (o, mut st, b) = begin();
        let mut x = b.clone();
        (x.weg, x.reden) = (true, String::new());
        assert_eq!(
            verschil(&mut st.clone(), &o.p, &Bronkast::default(), &x)
                .err()
                .unwrap()
                .status,
            422
        );
        x.reden = "Dubbel".into();
        let u = doe(&o, &st, &x);
        assert_eq!(u.telling.weg, 10);
        zet(&o, &mut st, &u.verzoek.unwrap(), 2);
        assert!(st.paginas(&o).is_empty() && st.zinnen("netto-nul").is_empty());
        let l = st.geschiedenis(&o, "netto-nul");
        assert_eq!((l.len(), l[0]["weg"].as_u64()), (2, Some(10)));
        // De vorige versie openen en opnieuw voorstellen.
        let toen = st.van_toen(&o, "netto-nul", 1).unwrap();
        assert_eq!(
            toen["pagina"]["secties"][1]["zinnen"]
                .as_array()
                .unwrap()
                .len(),
            5
        );
        let u = doe(&o, &st, &blad());
        assert!(u.goed());
        zet(&o, &mut st, &u.verzoek.unwrap(), 3);
        assert_eq!(koppen(&st, &o).len(), 4);
        assert!(
            st.van_toen(&o, "netto-nul", 9).is_none() && st.van_toen(&o, "netto-nul", 0).is_none()
        );
    }

    #[test]
    fn een_voorbeeld_laat_zien_wat_een_voorstel_doet() {
        let (o, mut st, b) = begin();
        let mut x = b.clone();
        x.secties[1].regels[3].tekst = "Herschreven alinea.".into();
        x.secties[1].regels.remove(1);
        x.secties[3].regels.push(r("Erbij.", "nummer", &["ene"]));
        x.titel = "Netto nul uitgelegd".into();
        let v = doe(&o, &st, &x).verzoek.unwrap();
        let vs = o.versies(&st, &v).unwrap();
        zet_versies(&o, &mut st, vs, 2, GESTELD);
        assert_eq!(
            st.paginas(&o)[0].titel,
            "Netto nul",
            "een voorstel verandert niets"
        );
        let j = st.voorbeeld(&o, "v2").unwrap();
        let p = &j["paginas"][0];
        assert_eq!(p["titel"], "Netto nul uitgelegd");
        assert_eq!(p["weg"][0]["tekst"], "30 procent minder");
        assert_eq!(p["kop"][0]["veld"], "Titel");
        let merken: Vec<&str> = p["pagina"]["secties"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|s| s["zinnen"].as_array().unwrap())
            .filter_map(|z| z["voorstel"].as_str())
            .collect();
        assert_eq!(merken, ["gewijzigd", "nieuw"]);
        assert!(st.voorbeeld(&o, "v1").is_none(), "daar is al over besloten");
    }

    #[test]
    fn okf_heen_en_terug() {
        let (o, mut st, _) = begin();
        let bestand = bundel(&st, &o)["netto-nul.md"].clone();
        assert!(
            bestand.contains("tags: [\"Klimaat\", \"Luchtvaart\"]")
                && bestand.contains("### Cijfers"),
            "{bestand}"
        );
        let lees = |st: &Stand, t: &str| {
            okf(&mut st.clone(), &o, &Bronkast::default(), "netto-nul.md", t).unwrap()
        };
        let i = lees(&st, &bestand);
        assert!(
            i.verzoek.is_none() && i.af.is_empty(),
            "{:?} {:?}",
            i.verzoek,
            i.af
        );

        let anders = bestand
            .replace("Een inleiding.", "Een betere inleiding.")
            .replace("## Hoe", "## Hoe dan")
            .replace("- 90 procent netto[^net]\n", "- 95 procent netto[^net]\n")
            .replace("aliases: [\"Net zero\"]", "aliases: [\"Net zero\", \"NZ\"]")
            + "\nZonder bron.\n";
        let i = lees(&st, &anders);
        assert_eq!(
            (
                i.telling.nieuw,
                i.telling.gewijzigd,
                i.telling.weg,
                i.telling.kop
            ),
            (0, 1, 0, true)
        );
        let af: Vec<&str> = i.af.iter().map(|a| a.reden.as_str()).collect();
        assert_eq!(af.len(), 2, "{af:?}");
        zet(&o, &mut st, &i.verzoek.unwrap(), 2);
        let p = &st.paginas(&o)[0];
        assert_eq!(p.andere_namen, ["Net zero", "NZ"]);
        assert_eq!(koppen(&st, &o)[3], ("Hoe dan".into(), 2, 2));
        assert_eq!(
            p.secties[1].zinnen[2].tekst, "90 procent netto",
            "wat afvalt, blijft staan zoals het was"
        );
        // Het oude bestand nog een keer: wat intussen veranderde, blijft.
        let i = lees(&st, &bestand);
        assert!(i.verzoek.is_none(), "{:?}", i.verzoek);
    }
}
