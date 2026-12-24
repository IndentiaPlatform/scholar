//! Tekst die buiten de schrijver om is gemaakt: een antwoord van de assistent van Scholar, een zin met een nieuw citaat,
//! of een OKF-bestand dat iemand in een andere editor heeft bewerkt. Alles wordt een voorstel. Wat geen letterlijk citaat
//! heeft, valt af met de reden erbij.
//!
//! Terugschrijven van een gewijzigde bundel is een idee uit GoogleCloudPlatform/knowledge-compiler (`vault_correct.py`,
//! Apache-2.0); de code hier is eigen werk.

use crate::model::{lijst_van, steun, Soort};
use crate::opslag::{Claim, Opslag, Stand, Verzoek, Werk, Wijziging};
use crate::pagina::{
    self, hoogste_sectie, indeling, keur_vorm, sectie_van, Basis, Blad, Deel, Koppen, Regel,
    Telling,
};
use crate::schrijver::{slak, Bronkast};
use crate::tekst::{doelen, kaal, norm, zonder_schakels};
use crate::{Fout, Uitkomst};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// Een citaat zoals een mens of de assistent het aanwijst. De server zoekt het zelf op.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Aanhaling {
    pub werk: String,
    #[serde(default)]
    pub pagina: i64,
    pub citaat: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NieuweZin {
    pub tekst: String,
    #[serde(default)]
    pub bronnen: Vec<Aanhaling>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NieuweSectie {
    pub kop: String,
    pub zinnen: Vec<NieuweZin>,
}

/// Een artikel in wording.
#[derive(Clone, Debug, Deserialize)]
pub struct Stuk {
    #[serde(default)]
    pub id: Option<String>,
    pub titel: String,
    #[serde(default)]
    pub beschrijving: String,
    #[serde(default, rename = "type")]
    pub soort: String,
    #[serde(default)]
    pub reden: String,
    /// Alleen nakijken: welke zinnen zouden afvallen? Er wordt niets vastgelegd.
    #[serde(default)]
    pub proef: bool,
    pub secties: Vec<NieuweSectie>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Afgevallen {
    pub tekst: String,
    pub reden: String,
}

/// Citaten die nog niet in de graaf staan, met hun publicaties. `meld_aan` zet ze erin vlak voordat een voorstel ze nodig heeft.
#[derive(Clone, Default)]
pub struct Nieuw {
    werken: BTreeMap<String, Werk>,
    claims: BTreeMap<String, Claim>,
}

impl Nieuw {
    /// Zoekt het citaat op en maakt het bekend in deze stand. Bestaat het al in de graaf, dan telt dat.
    pub fn claim(&mut self, st: &mut Stand, kast: &Bronkast, a: &Aanhaling) -> Uitkomst<Claim> {
        let citaat = norm(&a.citaat);
        if let Some(c) = st
            .claims
            .values()
            .find(|c| c.werk == a.werk && c.citaat == citaat)
        {
            return Ok(c.clone());
        }
        let b = kast.0.get(&a.werk).ok_or_else(|| {
            Fout::new(
                422,
                "Van deze publicatie is geen tekst beschikbaar om het citaat na te kijken.",
            )
        })?;
        let c = b.claim(&citaat, a.pagina).ok_or_else(|| {
            Fout::new(
                422,
                "Dit citaat staat niet woord voor woord in de publicatie.",
            )
        })?;
        st.werken
            .entry(b.werk.id.clone())
            .or_insert_with(|| b.werk.clone());
        st.claims.entry(c.id.clone()).or_insert_with(|| c.clone());
        self.werken.insert(b.werk.id.clone(), b.werk.clone());
        self.claims.insert(c.id.clone(), c.clone());
        Ok(c)
    }

    /// Schrijft de citaten die deze wijzigingen echt gebruiken.
    pub async fn meld_aan(
        &self,
        o: &Opslag,
        kast: &Bronkast,
        ws: &[Wijziging],
        echt: &Stand,
    ) -> Uitkomst<()> {
        let nodig: BTreeSet<&str> = ws
            .iter()
            .flat_map(|w| w.steun.iter().map(|s| s.claim.as_str()))
            .collect();
        let claims: Vec<Claim> = self
            .claims
            .values()
            .filter(|c| nodig.contains(c.id.as_str()) && !echt.claims.contains_key(&c.id))
            .cloned()
            .collect();
        if claims.is_empty() {
            return Ok(());
        }
        let werken: Vec<Werk> = self
            .werken
            .values()
            .filter(|w| claims.iter().any(|c| c.werk == w.id) && !echt.werken.contains_key(&w.id))
            .cloned()
            .collect();
        o.bronnen(None, &werken, &claims, |w, p| kast.bladzijde(w, p))
            .await?;
        Ok(())
    }
}

/// Verwijzingen naar artikelen die niet bestaan worden gewone tekst.
fn schakels_kloppend(st: &Stand, t: &str) -> String {
    let dood: BTreeSet<String> = doelen(t)
        .into_iter()
        .filter(|d| st.geldend(Soort::Kop, d).is_none())
        .collect();
    zonder_schakels(t, |d| dood.contains(d))
}

/// Een zin die alle harde controles haalt, of de reden waarom niet.
fn zin(
    st: &Stand,
    artikel: &str,
    velden: BTreeMap<String, String>,
    claims: &[String],
) -> Result<Wijziging, String> {
    let w = Wijziging {
        soort: Soort::Zin,
        plek: Some(pagina::plek()),
        pagina: Some(artikel.into()),
        velden,
        steun: steun(claims),
        basis: None,
    };
    keur_vorm(st, &w).map_err(|f| f.0)?;
    Ok(w)
}

/// Een artikel uit losse zinnen met aanhalingen. Bestaat het artikel al, dan komen de zinnen er als nieuwe secties bij.
pub fn stuk(
    st: &mut Stand,
    kast: &Bronkast,
    s: &Stuk,
) -> Uitkomst<(Verzoek, Nieuw, Vec<Afgevallen>)> {
    let titel = norm(&s.titel);
    let id = Some(slak(s.id.as_deref().unwrap_or(&titel)))
        .filter(|i| !i.is_empty())
        .ok_or_else(|| Fout::new(422, "Het artikel heeft een titel nodig."))?;
    let oud = st.geldend(Soort::Kop, &id).is_some();
    let (mut nieuw, mut af, mut ws) = (Nieuw::default(), Vec::new(), Vec::new());
    let begin = hoogste_sectie(st, &id);
    for (i, sec) in s.secties.iter().take(12).enumerate() {
        for (n, z) in sec.zinnen.iter().take(40).enumerate() {
            let tekst = schakels_kloppend(st, &norm(&z.tekst));
            let mut claims = Vec::new();
            let mut reden = None;
            for a in z.bronnen.iter().take(6) {
                match nieuw.claim(st, kast, a) {
                    Ok(c) if !claims.contains(&c.id) => claims.push(c.id),
                    Ok(_) => {}
                    Err(f) => reden = Some(f.tekst),
                }
            }
            let velden = [
                ("tekst", tekst.clone()),
                ("sectie", norm(&sec.kop)),
                ("sectieorde", (begin + i as f64 + 1.0).to_string()),
                ("orde", (n + 1).to_string()),
            ]
            .map(|(k, v)| (k.to_string(), v))
            .into();
            match reden.map_or_else(|| zin(st, &id, velden, &claims), Err) {
                Ok(w) => ws.push(w),
                Err(reden) => af.push(Afgevallen { tekst, reden }),
            }
        }
    }
    if ws.is_empty() {
        return Err(Fout::new(
            422,
            af.first()
                .map_or("Er staat geen zin in dit artikel.".into(), |a| {
                    format!("Geen enkele zin kan mee. {}", a.reden)
                }),
        ));
    }
    if !oud {
        let velden = [
            ("titel", titel.clone()),
            ("beschrijving", norm(&s.beschrijving)),
            (
                "type",
                Some(norm(&s.soort))
                    .filter(|x| !x.is_empty())
                    .unwrap_or_else(|| "Begrip".into()),
            ),
        ]
        .map(|(k, v)| (k.to_string(), v))
        .into();
        ws.insert(
            0,
            Wijziging {
                soort: Soort::Kop,
                plek: Some(id),
                pagina: None,
                velden,
                steun: vec![],
                basis: None,
            },
        );
    }
    let r = Verzoek {
        aanleiding: if oud { "Aanvulling" } else { "Nieuw artikel" }.into(),
        reden: norm(&s.reden),
        soort: "mens".into(),
        wijzigingen: ws,
        citaten: vec![],
    };
    Ok((r, nieuw, af))
}

/// Eén zin uit een OKF-bestand: de tekst met Markdown-verwijzingen als artikel-id, haar vorm en haar voetnoten.
#[derive(Clone, Debug, PartialEq)]
struct Zinnetje {
    tekst: String,
    vorm: &'static str,
    noten: Vec<String>,
}

#[derive(Debug, Default)]
struct Kopje {
    kop: String,
    niveau: u8,
    zinnen: Vec<Zinnetje>,
}

#[derive(Debug, Default)]
struct Bestand {
    kop: Value,
    titel: String,
    inleiding: String,
    /// De eerste alinea zonder voetnoot boven de eerste kop. Bij een bundel van deze wiki is dat de samenvatting.
    aanhef: String,
    secties: Vec<Kopje>,
    noten: BTreeMap<String, String>,
}

/// De voetnoot van tekst van de redactie zelf.
pub const EIGEN: &str = "eigen";

/// `[tekst](/netto-nul.md)` wordt `[tekst](netto-nul)`. Een verwijzing naar buiten wordt gewone tekst.
fn schakel_in(t: &str) -> String {
    let (mut uit, mut rest) = (String::new(), t);
    while let Some(m) = rest.find("](") {
        let Some(e) = rest[m..].find(')').map(|i| i + m) else {
            break;
        };
        let Some(a) = rest[..m].rfind('[') else {
            uit.push_str(&rest[..e + 1]);
            rest = &rest[e + 1..];
            continue;
        };
        let (tekst, doel) = (&rest[a + 1..m], rest[m + 2..e].trim());
        uit.push_str(&rest[..a]);
        let id = doel
            .trim_start_matches("./")
            .trim_start_matches('/')
            .strip_suffix(".md")
            .filter(|d| slak(d) == **d);
        match id {
            Some(id) => uit.push_str(&format!("[{tekst}]({id})")),
            None => uit.push_str(tekst),
        }
        rest = &rest[e + 1..];
    }
    uit + rest
}

/// Haalt de voetnoten uit een stuk tekst: `a[^x] b[^y]` wordt `a b` met x en y.
fn noten_uit(t: &str) -> (String, Vec<String>) {
    let (mut uit, mut noten, mut rest) = (String::new(), Vec::new(), t);
    while let Some((voor, na)) = rest.split_once("[^") {
        let Some((n, r)) = na.split_once(']') else {
            break;
        };
        uit.push_str(voor);
        if !noten.contains(&n.to_string()) {
            noten.push(n.to_string());
        }
        rest = r;
    }
    (uit + rest, noten)
}

/// De platte tekst van een sectie, in zinnen geknipt. Een zin loopt tot en met zijn voetnoten.
#[derive(Default)]
struct Lezer {
    secties: Vec<Kopje>,
    alinea: String,
    /// Hoe de eerstvolgende zin begint.
    vorm: &'static str,
}

impl Lezer {
    fn zin(&mut self, tekst: String, noten: Vec<String>) {
        if tekst.is_empty() {
            return;
        }
        if self.secties.is_empty() {
            self.secties.push(Kopje {
                niveau: 2,
                ..Default::default()
            });
        }
        let vorm = std::mem::take(&mut self.vorm);
        if let Some(s) = self.secties.last_mut() {
            s.zinnen.push(Zinnetje { tekst, vorm, noten });
        }
    }
    fn klaar(&mut self) {
        let mut rest = std::mem::take(&mut self.alinea);
        while let Some(i) = rest.find("[^") {
            let (tekst, mut na) = (rest[..i].to_string(), rest[i..].to_string());
            let mut noten = Vec::new();
            while let Some((n, r)) = na.strip_prefix("[^").and_then(|x| x.split_once(']')) {
                noten.push(n.to_string());
                na = r.to_string();
            }
            if noten.is_empty() {
                break;
            }
            // Staat de punt achter de voetnoot, dan hoort zij nog bij de zin.
            let punt = na.starts_with('.').then(|| na.remove(0));
            self.zin(norm(&schakel_in(&tekst)) + punt.map_or("", |_| "."), noten);
            rest = na;
        }
        // Wat zonder voetnoot overblijft, heeft geen bewijs.
        self.zin(norm(&schakel_in(&rest)), vec![]);
    }
    fn blok(&mut self, vorm: &'static str) {
        self.klaar();
        self.vorm = vorm;
    }
    fn kop(&mut self, kop: &str, niveau: u8) {
        self.blok("alinea");
        self.secties.push(Kopje {
            kop: norm(&schakel_in(kop)),
            niveau,
            zinnen: vec![],
        });
    }
}

/// `1. tekst` of `1) tekst`.
fn genummerd(r: &str) -> Option<&str> {
    let n = r.bytes().take_while(u8::is_ascii_digit).count();
    (1..=3).contains(&n).then(|| {
        r[n..]
            .strip_prefix(". ")
            .or_else(|| r[n..].strip_prefix(") "))
    })?
}

fn cellen(r: &str) -> Option<Vec<String>> {
    let r = r.trim().strip_prefix('|')?;
    Some(
        r.strip_suffix('|')
            .unwrap_or(r)
            .split('|')
            .map(norm)
            .collect(),
    )
}
/// De streepjes onder de kop van een tabel: `| --- | :-: |`.
fn is_streep(c: &[String]) -> bool {
    c.iter()
        .all(|x| x.contains('-') && x.chars().all(|c| matches!(c, '-' | ':' | ' ')))
}

fn ontleed(inhoud: &str) -> Uitkomst<Bestand> {
    let fout = || {
        Fout::new(
            422,
            "Dit is geen OKF-bestand: de kop tussen --- ontbreekt of is onleesbaar.",
        )
    };
    let t = inhoud.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let (kop, body) = t
        .strip_prefix("---\n")
        .and_then(|r| r.split_once("\n---\n"))
        .ok_or_else(fout)?;
    let kop: Value = serde_yaml_ng::from_str(kop).map_err(|_| fout())?;
    if !kop.is_object() {
        return Err(fout());
    }
    let mut b = Bestand {
        titel: norm(kop["title"].as_str().unwrap_or("")),
        inleiding: norm(kop["description"].as_str().unwrap_or("")),
        kop,
        ..Default::default()
    };
    let mut l = Lezer {
        vorm: "alinea",
        ..Default::default()
    };
    let regels: Vec<&str> = body.lines().collect();
    for (i, r) in regels.iter().enumerate() {
        if let Some((n, t)) = r.strip_prefix("[^").and_then(|x| x.split_once("]:")) {
            l.blok("alinea");
            b.noten.insert(n.into(), norm(t));
        } else if let Some(k) = r.strip_prefix("# ") {
            l.blok("alinea");
            if b.titel.is_empty() {
                b.titel = norm(k);
            }
        } else if let Some(k) = r.strip_prefix("## ") {
            l.kop(k, 2);
        } else if let Some(k) = r
            .strip_prefix("###")
            .and_then(|k| k.trim_start_matches('#').strip_prefix(' '))
        {
            l.kop(k, 3);
        } else if r.trim().is_empty() {
            l.blok("alinea");
        } else if let Some(c) = cellen(r) {
            let kopregel = regels
                .get(i + 1)
                .and_then(|n| cellen(n))
                .is_some_and(|n| is_streep(&n));
            // De streep zelf, en een lege kop boven een tabel zonder koppen, zijn alleen opmaak.
            if !is_streep(&c) && !(kopregel && c.iter().all(String::is_empty)) {
                l.blok(if kopregel { "tabelkop" } else { "tabelrij" });
                let (tekst, noten) = noten_uit(&c.join(" | "));
                l.zin(norm(&schakel_in(&tekst)), noten);
            }
            l.vorm = "alinea";
        } else {
            let mut r = r.trim();
            if let Some(p) = ["- ", "* ", "+ "].iter().find_map(|x| r.strip_prefix(x)) {
                l.blok("punt");
                r = p;
            } else if let Some(p) = genummerd(r) {
                l.blok("nummer");
                r = p;
            }
            // Een regel die op voetnoten eindigt is af. Zo blijft een zin zonder voetnoot los van de volgende.
            l.alinea.push_str(r);
            if r.ends_with(']') && r.contains("[^") {
                l.klaar();
            } else {
                l.alinea.push(' ');
            }
        }
    }
    l.klaar();
    if let Some(s) = l.secties.first_mut().filter(|s| s.kop.is_empty()) {
        if s.zinnen.first().is_some_and(|z| z.noten.is_empty()) {
            b.aanhef = s.zinnen.remove(0).tekst;
        }
    }
    l.secties
        .retain(|s| !s.kop.is_empty() || !s.zinnen.is_empty());
    b.secties = l.secties;
    Ok(b)
}

/// Welk deel van de woorden twee zinnen delen, van 0 tot 1.
fn lijkt(a: &str, b: &str) -> f64 {
    let w = |t: &str| {
        kaal(t)
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|x| !x.is_empty())
            .map(str::to_string)
            .collect::<BTreeSet<_>>()
    };
    let (x, y) = (w(a), w(b));
    let samen = x.intersection(&y).count() as f64;
    samen / (x.len().max(y.len()).max(1)) as f64
}

/// Wat er met een ingelezen bestand gebeurt.
pub struct Ingelezen {
    pub titel: String,
    pub verzoek: Option<Verzoek>,
    pub nieuw: Nieuw,
    pub af: Vec<Afgevallen>,
    pub telling: Telling,
}

/// Een zin zoals zij was toen het bestand is gemaakt.
struct Toen {
    plek: String,
    hash: String,
    tekst: String,
    sleutel: String,
    geteld: bool,
}

/// Koppelt elke zin uit het bestand aan de zin die zij was: eerst de gelijke, dan de meest gelijkende die nog over is.
fn koppel(zinnen: &[&Zinnetje], toen: &[Toen]) -> Vec<Option<usize>> {
    let mut uit: Vec<Option<usize>> = vec![None; zinnen.len()];
    let mut vrij: BTreeSet<usize> = (0..toen.len()).collect();
    for (i, z) in zinnen.iter().enumerate() {
        if let Some(j) = vrij.iter().copied().find(|j| toen[*j].tekst == z.tekst) {
            uit[i] = Some(j);
            vrij.remove(&j);
        }
    }
    let mut paren: Vec<(f64, usize, usize)> = Vec::new();
    for (i, z) in zinnen.iter().enumerate().filter(|(i, _)| uit[*i].is_none()) {
        paren.extend(
            vrij.iter()
                .map(|j| (lijkt(&z.tekst, &toen[*j].tekst), i, *j))
                .filter(|p| p.0 >= 0.4),
        );
    }
    paren.sort_by(|a, b| b.0.total_cmp(&a.0));
    for (_, i, j) in paren {
        if uit[i].is_none() && vrij.remove(&j) {
            uit[i] = Some(j);
        }
    }
    uit
}

/// Voetnoot naar citaat: een bekend citaat van deze wiki, of de aanhaling uit het bestand.
fn voetnoot(
    st: &Stand,
    kast: &Bronkast,
    bron: &Value,
    noot: Option<&String>,
) -> Result<Aanhaling, String> {
    if let Some(c) = bron["x-indentia-claim"]
        .as_str()
        .and_then(|i| st.claims.values().find(|c| c.iri == i))
    {
        return Ok(Aanhaling {
            werk: c.werk.clone(),
            pagina: c.pagina,
            citaat: c.citaat.clone(),
        });
    }
    let adres = bron["resource"].as_str().unwrap_or("");
    let (kaal_adres, blad) = adres.split_once("#page=").unwrap_or((adres, "0"));
    let citaat = bron["x-indentia-quote"]
        .as_str()
        .map(str::to_string)
        .or_else(|| {
            let d = noot?;
            let (a, e) = (d.find(['"', '“'])?, d.rfind(['"', '”'])?);
            let a = a + d[a..].chars().next()?.len_utf8();
            (e > a).then(|| d[a..e].to_string())
        });
    let werk = kast.0.values().find(|w| {
        !kaal_adres.is_empty()
            && (w.werk.url == kaal_adres || w.werk.pdf.as_deref() == Some(kaal_adres))
    });
    match (werk, citaat) {
        (Some(w), Some(citaat)) => Ok(Aanhaling {
            werk: w.werk.id.clone(),
            pagina: blad.parse().unwrap_or(0),
            citaat,
        }),
        (None, _) => Err("De bron staat niet in Scholar.".into()),
        (_, None) => Err("Bij de bron staat geen letterlijk citaat.".into()),
    }
}

/// Een OKF-bestand als voorstel. Het bestand wordt een artikel zoals de bewerker dat instuurt; `pagina::verschil` bepaalt wat
/// er verandert. Kwam het uit deze wiki, dan gaat het om het verschil met de versie die toen is uitgevoerd: wat intussen door
/// een ander is veranderd, blijft staan en wordt gemeld. Een zin die niet kan, valt af; de rest gaat door.
pub fn okf(
    st: &mut Stand,
    o: &Opslag,
    kast: &Bronkast,
    naam: &str,
    inhoud: &str,
) -> Uitkomst<Ingelezen> {
    let b = ontleed(inhoud)?;
    let stam = naam.rsplit('/').next().unwrap_or(naam);
    let id = b.kop["x-indentia-iri"]
        .as_str()
        .and_then(|i| i.strip_prefix(o.p.plek(Soort::Kop, "").as_str()))
        .map(slak)
        .unwrap_or_else(|| slak(stam.trim_end_matches(".md")));
    if id.is_empty() || b.titel.is_empty() {
        return Err(Fout::new(422, "Dit bestand heeft geen naam of titel."));
    }
    let bronnen: BTreeMap<&str, &Value> = b.kop["sources"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| Some((s["id"].as_str()?, s)))
        .collect();
    let zinnen: Vec<&Zinnetje> = b.secties.iter().flat_map(|s| &s.zinnen).collect();
    let citaten: BTreeMap<&String, Result<Aanhaling, String>> = zinnen
        .iter()
        .flat_map(|z| &z.noten)
        .map(|n| {
            let bron = bronnen.get(n.as_str()).copied().unwrap_or(&Value::Null);
            (n, voetnoot(st, kast, bron, b.noten.get(n)))
        })
        .collect();

    let kop = st
        .geldend(Soort::Kop, &id)
        .filter(|k| !k.versie.ingetrokken())
        .cloned();
    let als_toen = |plek: &str, hash: &str| {
        let g = st.versies.get(&o.p.versie(Soort::Zin, plek, hash))?;
        (g.versie.pagina.as_deref() == Some(id.as_str())).then(|| Toen {
            plek: plek.into(),
            hash: hash.into(),
            tekst: st.ingevuld(&g.versie),
            sleutel: g.versie.veld("sectieorde").into(),
            geteld: !g.versie.veld("reeks").is_empty(),
        })
    };
    let uitgevoerd = b.kop["x-indentia-sentences"].as_array();
    // Is het artikel intussen weggehaald, dan komt het hele bestand terug als nieuw artikel.
    let toen: Vec<Toen> = match (&kop, uitgevoerd) {
        (None, _) => vec![],
        (_, Some(l)) => l
            .iter()
            .filter_map(|z| als_toen(z["id"].as_str()?, z["sha256"].as_str()?))
            .collect(),
        (_, None) => st
            .zinnen(&id)
            .iter()
            .filter_map(|g| als_toen(&g.versie.plek, &g.hash))
            .collect(),
    };
    let koppeling = koppel(&zinnen, &toen);
    let gekoppeld: BTreeSet<usize> = koppeling.iter().flatten().copied().collect();
    // Een getelde zin haalt u niet weg met een bestand, en uit een bestand van elders volgt nooit dat een zin weg moet.
    let basis = Basis {
        kop: kop.as_ref().map(|k| k.hash.clone()),
        zinnen: toen
            .iter()
            .enumerate()
            .filter(|(j, t)| gekoppeld.contains(j) || uitgevoerd.is_some() && !t.geteld)
            .map(|(_, t)| (t.plek.clone(), t.hash.clone()))
            .collect(),
    };

    // Elke kop uit het bestand krijgt de sleutel van dezelfde kop in de wiki, of anders die van de zinnen eronder.
    let koppen = indeling(
        kop.as_ref().map_or("", |k| k.versie.veld("indeling")),
        st.zinnen(&id).into_iter().map(sectie_van),
    );
    let kop_toen = b.kop["x-indentia-head-sha256"]
        .as_str()
        .and_then(|h| st.versies.get(&o.p.versie(Soort::Kop, &id, h)));
    // Weten we hoe de koppen toen waren, dan telt alleen wat het bestand daaraan veranderde.
    let koppen_toen = kop_toen.map(|k| {
        let hier = toen.iter().filter_map(|t| {
            let g = st.versies.get(&o.p.versie(Soort::Zin, &t.plek, &t.hash))?;
            Some(sectie_van(g))
        });
        indeling(k.versie.veld("indeling"), hier)
    });
    let mut over: Vec<&(String, String, u8)> =
        koppen_toen.as_ref().unwrap_or(&koppen).iter().collect();
    let mut sleutels: Vec<Option<String>> = b
        .secties
        .iter()
        .map(|s| {
            let i = over.iter().position(|k| k.1 == s.kop)?;
            Some(over.remove(i).0.clone())
        })
        .collect();
    let mut n = 0;
    let mut secties = Vec::new();
    for (i, s) in b.secties.iter().enumerate() {
        let hier = &koppeling[n..n + s.zinnen.len()];
        if sleutels[i].is_none() {
            let mut telling: BTreeMap<&str, usize> = BTreeMap::new();
            for t in hier.iter().flatten().map(|j| &toen[*j]) {
                *telling.entry(&t.sleutel).or_default() += 1;
            }
            sleutels[i] = telling
                .into_iter()
                .filter(|(k, _)| over.iter().any(|o| o.0 == *k))
                .max_by_key(|x| x.1)
                .map(|x| x.0.to_string());
            over.retain(|k| Some(&k.0) != sleutels[i].as_ref());
        }
        let regels = s
            .zinnen
            .iter()
            .zip(hier)
            .map(|(z, j)| {
                let mut r = Regel {
                    plek: j.map(|j| toen[j].plek.clone()),
                    tekst: z.tekst.clone(),
                    vorm: z.vorm.into(),
                    eigen: z.noten.iter().any(|n| n == EIGEN),
                    ..Default::default()
                };
                for n in z.noten.iter().filter(|n| *n != EIGEN) {
                    match &citaten[n] {
                        Ok(a) => r.citaten.push(a.clone()),
                        Err(f) => r.fout = Some(f.clone()),
                    }
                }
                r
            })
            .collect();
        let mut d = Deel {
            orde: sleutels[i].clone(),
            kop: s.kop.clone(),
            niveau: s.niveau,
            regels,
        };
        let zoek = |l: &Koppen| l.iter().find(|k| Some(&k.0) == d.orde.as_ref()).cloned();
        if let (Some(t), Some(nu)) = (koppen_toen.as_ref().and_then(zoek), zoek(&koppen)) {
            if t.1 == d.kop {
                d.kop = nu.1;
            }
            if t.2 == d.niveau {
                d.niveau = nu.2;
            }
        }
        secties.push(d);
        n += s.zinnen.len();
    }
    // Staan de koppen nog in de volgorde van toen, dan geldt de volgorde van nu.
    let plaats = |l: &Koppen, d: &Deel| l.iter().position(|k| Some(&k.0) == d.orde.as_ref());
    if let Some(t) = &koppen_toen {
        if secties
            .windows(2)
            .all(|x| matches!((plaats(t, &x[0]), plaats(t, &x[1])), (Some(a), Some(b)) if a < b))
        {
            secties.sort_by_key(|d| plaats(&koppen, d).unwrap_or(usize::MAX));
        }
    }

    // Titel, samenvatting en onderwerpen: alleen wat in het bestand anders is dan toen, telt als wijziging.
    let kies = |veld: &str, uit_bestand: String| {
        let nu = kop.as_ref().map_or("", |k| k.versie.veld(veld));
        if uit_bestand.is_empty() || kop_toen.is_some_and(|t| t.versie.veld(veld) == uit_bestand) {
            nu.to_string()
        } else {
            uit_bestand
        }
    };
    let lijst = |k: &str| {
        b.kop[k]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join("; ")
    };
    // Wie de samenvatting in de lopende tekst verbetert en niet in de kop, bedoelt hetzelfde.
    let inleiding = match kop.as_ref().map(|k| k.versie.veld("beschrijving")) {
        Some(nu) if !b.aanhef.is_empty() && b.inleiding == nu => b.aanhef.clone(),
        _ => b.inleiding.clone(),
    };
    let mut blad = Blad {
        id: Some(id.clone()),
        titel: kies("titel", b.titel.clone()),
        beschrijving: kies("beschrijving", inleiding),
        soort: kies("type", norm(b.kop["type"].as_str().unwrap_or(""))),
        categorieen: lijst_van(&kies("categorieen", lijst("tags"))),
        andere_namen: lijst_van(&kies("andere_namen", lijst("aliases"))),
        reden: format!(
            "Uit het bestand {}.",
            stam.chars().take(120).collect::<String>()
        ),
        basis,
        secties,
        proef: false,
        vervangt: None,
        weg: false,
    };
    let mut af = Vec::new();
    let mut hier = st.clone();
    let mut u = pagina::verschil(&mut hier, &o.p, kast, &blad)?;
    if !u.kop.is_empty() {
        af.push(Afgevallen {
            tekst: blad.beschrijving.clone(),
            reden: u.kop.clone(),
        });
        blad.beschrijving = kop
            .as_ref()
            .map_or(String::new(), |k| k.versie.veld("beschrijving").into());
        hier = st.clone();
        u = pagina::verschil(&mut hier, &o.p, kast, &blad)?;
        if !u.kop.is_empty() {
            return Err(Fout::new(422, u.kop));
        }
    }
    *st = hier;
    af.extend(
        blad.secties
            .iter()
            .flat_map(|d| &d.regels)
            .zip(&u.regels)
            .filter(|(_, x)| !x.ok)
            .map(|(r, x)| Afgevallen {
                tekst: r.tekst.clone(),
                reden: if x.nu.is_some() {
                    "Deze zin is veranderd sinds het bestand is gemaakt. Haal een nieuw bestand op."
                        .into()
                } else {
                    x.reden.clone()
                },
            }),
    );
    af.extend(u.gebleven.iter().map(|t| Afgevallen {
        tekst: t.clone(),
        reden: "In het bestand is deze zin weg, maar iemand anders veranderde haar intussen. Zij blijft staan."
            .into(),
    }));
    // Blijft er van een nieuw artikel geen zin over, dan is een lege pagina geen voorstel waard.
    let leeg = kop.is_none() && !zinnen.is_empty() && u.telling.nieuw == 0;
    let verzoek = u.verzoek.filter(|_| !leeg).map(|v| Verzoek {
        aanleiding: "Ingelezen uit OKF".into(),
        ..v
    });
    Ok(Ingelezen {
        titel: b.titel,
        verzoek,
        nieuw: u.nieuw,
        af,
        telling: u.telling,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BESTAND: &str = "---\ntype: \"Begrip\"\ntitle: \"Proef\"\ndescription: Een proef.\nsources:\n  - id: a\n    resource: \"https://x.nl/r.pdf#page=2\"\n---\n\n# Proef\n\nEen proef.\n\n## Eerste kop\n\nEen zin met [netto nul](/netto-nul.md).[^a]\nTweede zin[^a][^b]. Losse zin zonder bron.\n\n## Tweede\n\n- Punt met [buiten](https://x.nl/a).[^b]\n\n[^a]: NLR 2022, p. 2: \"het citaat\"\n";

    #[test]
    fn een_bestand_wordt_zinnen_met_voetnoten() {
        let b = ontleed(BESTAND).unwrap();
        let z = |t: &str, v: &'static str, n: &[&str]| Zinnetje {
            tekst: t.into(),
            vorm: v,
            noten: n.iter().map(|x| x.to_string()).collect(),
        };
        assert_eq!(
            (b.titel.as_str(), b.aanhef.as_str()),
            ("Proef", "Een proef.")
        );
        assert_eq!(b.secties.len(), 2);
        assert_eq!(b.secties[0].kop, "Eerste kop");
        assert_eq!(
            b.secties[0].zinnen,
            [
                z("Een zin met [netto nul](netto-nul).", "alinea", &["a"]),
                z("Tweede zin.", "", &["a", "b"]),
                z("Losse zin zonder bron.", "", &[]),
            ]
        );
        assert_eq!(b.secties[1].zinnen, [z("Punt met buiten.", "punt", &["b"])]);
        assert!(b.noten["a"].contains("het citaat"));
    }

    #[test]
    fn opmaak_uit_markdown() {
        let b = ontleed("---\ntitle: x\n---\n\n# x\n\nSamenvatting.\n\nIntro met bron.[^a]\n\n## Een\n\nWaar het over gaat.[^eigen]\n\n1. Eerste.[^a]\n   Nog een zin daarbij.[^b]\n2. Tweede[^b].\n\n### Sub\n\n| Jaar | Uitstoot[^eigen] |\n|---|:--|\n| 2030 | [laag](/laag.md)[^a] |\n| 2050 | nul[^a][^b] |\n\n| | |\n| --- | --- |\n| los | rij[^a] |\nNa de tabel.[^a]\n").unwrap();
        let l: Vec<_> = b
            .secties
            .iter()
            .map(|s| {
                (
                    s.kop.as_str(),
                    s.niveau,
                    s.zinnen
                        .iter()
                        .map(|z| (z.vorm, z.tekst.as_str()))
                        .collect::<Vec<_>>(),
                )
            })
            .collect();
        assert_eq!(b.aanhef, "Samenvatting.");
        assert_eq!(
            l,
            [
                ("", 2, vec![("alinea", "Intro met bron.")]),
                (
                    "Een",
                    2,
                    vec![
                        ("alinea", "Waar het over gaat."),
                        ("nummer", "Eerste."),
                        ("", "Nog een zin daarbij."),
                        ("nummer", "Tweede."),
                    ]
                ),
                (
                    "Sub",
                    3,
                    vec![
                        ("tabelkop", "Jaar | Uitstoot"),
                        ("tabelrij", "2030 | [laag](laag)"),
                        ("tabelrij", "2050 | nul"),
                        ("tabelrij", "los | rij"),
                        ("alinea", "Na de tabel."),
                    ]
                ),
            ]
        );
        assert_eq!(b.secties[1].zinnen[0].noten, ["eigen"]);
        assert_eq!(b.secties[2].zinnen[2].noten, ["a", "b"]);
    }

    #[test]
    fn een_onleesbaar_bestand_is_een_fout_en_geen_paniek() {
        for t in [
            "",
            "# Kop",
            "---\n: [\n---\nx",
            "---\n- a\n---\nx",
            "---\ntitle: x\n---\n\nEen zin [^ zonder eind",
        ] {
            let _ = ontleed(t);
        }
        assert!(ontleed("# Kop").is_err());
    }

    #[test]
    fn gelijkenis() {
        assert!(
            lijkt(
                "De prijs daalt tot 1.600 euro in 2050.",
                "De prijs daalt tot 1.500 euro in 2050."
            ) > 0.8
        );
        assert!(lijkt("De prijs daalt.", "Schepen varen langzamer.") < 0.2);
    }
}
