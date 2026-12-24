//! Wat een lezer ziet: de graaf omgezet naar artikelen, een wachtrij en een geschiedenis. Hier wordt niets bewaard.

use crate::besluit::Wie;
use crate::model::{lijst_van, Gelezen, Soort, Versie, GESTELD, GOED, VERVALLEN};
use crate::opslag::{Opslag, Stand, Wissel};
use crate::pagina::{indeling, sectie_van, Koppen};
use crate::tekst::{doelen, kaal};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, Serialize)]
pub struct Zin {
    pub id: String,
    pub hash: String,
    /// De tekst met de getelde getallen ingevuld.
    pub tekst: String,
    /// De tekst zoals zij is opgeslagen, met invulplekken.
    pub ruw: String,
    pub claims: Vec<String>,
    /// `gecontroleerd`, `mens`, `deels`, `geteld` of `eigen`.
    pub stand: String,
    pub toelichting: String,
    pub door: String,
    pub van: String,
    pub op: String,
    pub reeks: String,
    pub telling: String,
    pub orde: String,
    /// `alinea`, `punt`, `nummer`, `tabelkop`, `tabelrij`, of leeg: dan loopt de zin door in het blok ervoor.
    pub vorm: String,
    /// Tekst van de redactie zelf, zonder bron.
    pub eigen: bool,
    /// Wat er met deze zin gebeurt in het voorstel of de versie die iemand bekijkt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voorstel: Option<&'static str>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Sectie {
    pub kop: String,
    /// De sleutel van de kop. Die blijft gelijk als de tekst van de kop verandert.
    pub orde: String,
    pub niveau: u8,
    pub zinnen: Vec<Zin>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Pagina {
    pub id: String,
    pub hash: String,
    #[serde(rename = "type")]
    pub soort: String,
    pub titel: String,
    pub beschrijving: String,
    pub categorieen: Vec<String>,
    pub andere_namen: Vec<String>,
    pub op: String,
    pub secties: Vec<Sectie>,
}

/// Eén bijwerking van een artikel: alles wat iemand in één besluit goedkeurde.
struct Moment<'a> {
    wissel: &'a Wissel,
    voorstel: &'a str,
    versies: Vec<&'a Gelezen>,
}

/// Zinnen in de volgorde van hun sleutels. De volgorde van de koppen zelf komt uit de indeling van het artikel.
pub fn op_volgorde(z: &mut [&Gelezen]) {
    let g = |v: &Gelezen, x: &str| v.versie.veld(x).parse::<f64>().unwrap_or(f64::MAX);
    z.sort_by(|a, b| {
        g(a, "sectieorde")
            .total_cmp(&g(b, "sectieorde"))
            .then(g(a, "orde").total_cmp(&g(b, "orde")))
    });
}

/// Een groot artikel gaat in meer commits. Voor een lezer is dat één besluit.
fn samen(a: &str, b: &str) -> bool {
    let t = |x: &str| chrono::DateTime::parse_from_rfc3339(x).map(|d| d.timestamp());
    matches!((t(a), t(b)), (Ok(a), Ok(b)) if (b - a).abs() < 120)
}

impl Pagina {
    pub fn zinnen(&self) -> impl Iterator<Item = &Zin> {
        self.secties.iter().flat_map(|s| &s.zinnen)
    }
}

impl Stand {
    pub fn titel_van(&self, pagina: &str) -> String {
        // Een artikel dat nog wacht heeft al een titel in zijn voorstel.
        let wacht = || {
            self.versies
                .values()
                .filter(|v| v.versie.soort == Soort::Kop && v.versie.plek == pagina && v.heel())
                .map(|v| v.versie.veld("titel").to_string())
                .find(|t| !t.is_empty())
        };
        self.geldend(Soort::Kop, pagina)
            .map(|k| k.versie.veld("titel").to_string())
            .or_else(|| self.titels.get(pagina).cloned())
            .or_else(wacht)
            .unwrap_or_else(|| {
                let t = pagina.replace('-', " ");
                t.chars()
                    .next()
                    .map(|c| c.to_uppercase().chain(t.chars().skip(1)).collect())
                    .unwrap_or_default()
            })
    }

    /// Een getal over de kennisbank zelf wordt geteld en nooit geschreven.
    pub fn ingevuld(&self, v: &Versie) -> String {
        let (t, reeks) = (v.veld("tekst"), v.veld("reeks"));
        if reeks.is_empty() {
            return t.into();
        }
        let werken: BTreeSet<&str> = self
            .claims
            .values()
            .filter(|c| c.groep == reeks)
            .map(|c| c.werk.as_str())
            .collect();
        let jaren: BTreeSet<i64> = werken
            .iter()
            .filter_map(|w| self.werken.get(*w))
            .map(|w| w.jaar)
            .collect();
        let jaren: Vec<String> = jaren.iter().map(i64::to_string).collect();
        let jaren = match jaren.split_last() {
            Some((l, r)) if !r.is_empty() => format!("{} en {l}", r.join(", ")),
            Some((l, _)) => l.clone(),
            None => "geen jaar".into(),
        };
        let zinnen = self
            .alles(Soort::Zin)
            .iter()
            .filter(|z| {
                z.versie
                    .steun
                    .iter()
                    .any(|s| self.claims.get(&s.claim).is_some_and(|c| c.groep == reeks))
            })
            .count();
        t.replace("{uitgaven}", &werken.len().to_string())
            .replace("{jaren}", &jaren)
            .replace("{zinnen}", &zinnen.to_string())
    }

    pub fn bekijk(&self, o: &Opslag, g: &Gelezen) -> Zin {
        let (v, iri) = (&g.versie, g.versie.iri(&o.p));
        let naam = |w: Option<&Wissel>| w.map(|w| self.naam(&w.wie)).unwrap_or_default();
        let goed = self.wissel(&iri, GOED);
        // Iemand las het citaat en vindt dat het klopt. `deels` blijft staan: daar zegt de keurder wat er ontbreekt.
        let stand = if !v.veld("reeks").is_empty() {
            "geteld"
        } else if v.eigen() {
            "eigen"
        } else if g.oordeel.steunt() {
            "gecontroleerd"
        } else if g.oordeel.oordeel == "deels" {
            "deels"
        } else {
            "mens"
        };
        Zin {
            id: v.plek.clone(),
            hash: g.hash.clone(),
            tekst: self.ingevuld(v),
            ruw: v.veld("tekst").into(),
            claims: v.claims(),
            stand: stand.into(),
            toelichting: g.oordeel.toelichting.clone(),
            door: naam(goed),
            van: naam(self.wissel(&iri, GESTELD)),
            op: goed.map(|w| w.op.clone()).unwrap_or_default(),
            reeks: v.veld("reeks").into(),
            telling: v.veld("telling").into(),
            orde: v.veld("orde").into(),
            vorm: v.veld("vorm").into(),
            eigen: v.eigen(),
            voorstel: None,
        }
    }

    /// Een artikel uit een kop en zinnen, van nu, van toen of zoals een voorstel het zou maken. De zinnen staan al op volgorde.
    fn pagina_uit(&self, o: &Opslag, k: &Gelezen, zinnen: &[&Gelezen]) -> Pagina {
        let v = &k.versie;
        let mut op = self
            .wissel(&v.iri(&o.p), GOED)
            .map(|w| w.op.clone())
            .unwrap_or_default();
        let koppen = indeling(v.veld("indeling"), zinnen.iter().map(|g| sectie_van(g)));
        let mut secties: Vec<Sectie> = koppen
            .into_iter()
            .map(|(orde, kop, niveau)| Sectie {
                kop,
                orde,
                niveau,
                zinnen: vec![],
            })
            .collect();
        for g in zinnen {
            let z = self.bekijk(o, g);
            op = op.max(z.op.clone());
            if let Some(s) = secties
                .iter_mut()
                .find(|s| s.orde == g.versie.veld("sectieorde"))
            {
                s.zinnen.push(z);
            }
        }
        Pagina {
            id: v.plek.clone(),
            hash: k.hash.clone(),
            soort: v.veld("type").into(),
            titel: v.veld("titel").into(),
            beschrijving: v.veld("beschrijving").into(),
            categorieen: lijst_van(v.veld("categorieen")),
            andere_namen: lijst_van(v.veld("andere_namen")),
            op,
            secties,
        }
    }

    pub fn paginas(&self, o: &Opslag) -> Vec<Pagina> {
        let mut l: Vec<Pagina> = self
            .alles(Soort::Kop)
            .into_iter()
            .map(|k| self.pagina_uit(o, k, &self.zinnen(&k.versie.plek)))
            .collect();
        l.sort_by_key(|p| p.titel.to_lowercase());
        l
    }

    /// Artikelen waar een zin of verband naar verwijst en die er nog niet zijn.
    pub fn gewenst(&self) -> BTreeSet<String> {
        let van_zin = self
            .alles(Soort::Zin)
            .into_iter()
            .flat_map(|z| doelen(z.versie.veld("tekst")));
        let van_verband = self.alles(Soort::Verband).into_iter().flat_map(|v| {
            [
                v.versie.veld("van").to_string(),
                v.versie.veld("naar").to_string(),
            ]
        });
        van_zin
            .chain(van_verband)
            .filter(|d| {
                self.geldend(Soort::Kop, d)
                    .is_none_or(|k| k.versie.ingetrokken())
            })
            .collect()
    }

    /// De tekst waaraan een mens deze versie herkent.
    pub fn leesbaar(&self, v: &Versie) -> String {
        if v.ingetrokken() {
            return String::new();
        }
        match v.soort {
            Soort::Kop => format!("{}. {}", v.veld("titel"), v.veld("beschrijving")),
            Soort::Zin => self.ingevuld(v),
            Soort::Verband => format!(
                "{} {} {}",
                self.titel_van(v.veld("van")),
                v.veld("verband"),
                self.titel_van(v.veld("naar"))
            ),
            Soort::Tegenspraak => format!("{} {}", v.veld("vraag"), v.veld("uitleg")),
        }
    }

    fn vorige(&self, o: &Opslag, v: &Versie) -> Option<&Gelezen> {
        self.versies
            .get(&o.p.versie(v.soort, &v.plek, v.basis.as_ref()?))
    }

    /// Wat een versie met haar plek doet.
    fn hoe(&self, o: &Opslag, v: &Versie) -> &'static str {
        match self.vorige(o, v).filter(|x| !x.versie.ingetrokken()) {
            _ if v.ingetrokken() => "weg",
            None => "nieuw",
            Some(x)
                if x.versie.veld("tekst") != v.veld("tekst")
                    || x.versie.steun != v.steun
                    || x.versie.eigen() != v.eigen()
                    || v.soort != Soort::Zin =>
            {
                "gewijzigd"
            }
            _ => "verplaatst",
        }
    }

    /// Wat er boven de zinnen verandert, per onderdeel: titel, samenvatting, onderwerpen en koppen.
    fn kopverschil(&self, o: &Opslag, v: &Versie) -> Vec<Value> {
        let oud = self.vorige(o, v).map(|x| &x.versie);
        let koppen = |v: Option<&Versie>| {
            let Some(v) = v else { return String::new() };
            indeling(v.veld("indeling"), [])
                .iter()
                .filter(|k| !k.1.is_empty())
                .map(|k| format!("{}{}", if k.2 > 2 { "- " } else { "" }, k.1))
                .collect::<Vec<_>>()
                .join("; ")
        };
        let veld = |v: Option<&Versie>, k: &str| match k {
            "indeling" => koppen(v),
            _ => v.map_or(String::new(), |v| v.veld(k).into()),
        };
        [
            ("titel", "Titel"),
            ("beschrijving", "Samenvatting"),
            ("type", "Soort"),
            ("categorieen", "Categorieën"),
            ("andere_namen", "Andere namen"),
            ("indeling", "Koppen"),
        ]
        .into_iter()
        .map(|(k, naam)| (naam, veld(oud, k), veld(Some(v), k)))
        .filter(|(_, oud, nu)| oud != nu)
        .map(|(naam, oud, nu)| json!({"veld": naam, "oud": oud, "nu": nu}))
        .collect()
    }

    /// De kop waar een zin onder staat. Een kop die later een andere tekst kreeg, staat in de indeling van het artikel.
    pub fn kop_van(&self, v: &Versie) -> String {
        let koppen: Koppen = v
            .pagina
            .as_deref()
            .and_then(|p| self.geldend(Soort::Kop, p))
            .map(|k| indeling(k.versie.veld("indeling"), []))
            .unwrap_or_default();
        koppen
            .into_iter()
            .find(|k| k.0 == v.veld("sectieorde"))
            .map_or_else(|| v.veld("sectie").into(), |k| k.1)
    }

    /// De bijwerkingen van een artikel, oudste eerst.
    fn momenten(&self, pagina: &str) -> Vec<Moment<'_>> {
        let mut uit: Vec<Moment> = Vec::new();
        for w in self.wissels.iter().filter(|w| w.naar == GOED) {
            let Some(g) = self
                .versies
                .get(&w.versie)
                .filter(|g| g.versie.pagina.as_deref() == Some(pagina) && g.heel())
            else {
                continue;
            };
            match uit.last_mut() {
                Some(m)
                    if m.voorstel == g.voorstel
                        && m.wissel.wie == w.wie
                        && samen(&m.wissel.op, &w.op) =>
                {
                    m.versies.push(g)
                }
                _ => uit.push(Moment {
                    wissel: w,
                    voorstel: &g.voorstel,
                    versies: vec![g],
                }),
            }
        }
        uit
    }

    fn moment(&self, o: &Opslag, nr: usize, m: &Moment) -> Value {
        let mut telling: BTreeMap<&str, usize> = BTreeMap::new();
        for g in m.versies.iter().filter(|g| g.versie.soort == Soort::Zin) {
            *telling.entry(self.hoe(o, &g.versie)).or_default() += 1;
        }
        let kop = m.versies.iter().find(|g| g.versie.soort == Soort::Kop);
        let v = self
            .voorstellen
            .get(m.voorstel.rsplit('/').next().unwrap_or_default());
        let n = |k: &str| telling.get(k).copied().unwrap_or(0);
        json!({
            "nr": nr, "op": m.wissel.op, "door": self.naam(&m.wissel.wie), "van": self.wissel(&m.versies[0].versie.iri(&o.p), GESTELD).map(|w| self.naam(&w.wie)),
            "aanleiding": v.map(|v| &v.aanleiding), "reden": v.map(|v| &v.reden),
            "nieuw": n("nieuw"), "gewijzigd": n("gewijzigd"), "verplaatst": n("verplaatst"), "weg": n("weg"), "kop": kop.map(|k| self.kopverschil(o, &k.versie)).unwrap_or_default(),
        })
    }

    pub fn geschiedenis(&self, o: &Opslag, pagina: &str) -> Vec<Value> {
        self.momenten(pagina)
            .iter()
            .enumerate()
            .rev()
            .map(|(i, m)| self.moment(o, i + 1, m))
            .collect()
    }

    /// Het artikel zoals het na bijwerking `nr` op de pagina stond, met wat er toen veranderde.
    pub fn van_toen(&self, o: &Opslag, pagina: &str, nr: usize) -> Option<Value> {
        let l = self.momenten(pagina);
        let m = l.get(nr.checked_sub(1)?)?;
        let mut stond: BTreeMap<(Soort, &str), &Gelezen> = BTreeMap::new();
        for g in l[..nr].iter().flat_map(|m| &m.versies) {
            stond.insert((g.versie.soort, &g.versie.plek), g);
        }
        let kop = *stond.get(&(Soort::Kop, pagina))?;
        let mut zinnen: Vec<&Gelezen> = stond
            .values()
            .copied()
            .filter(|g| g.versie.soort == Soort::Zin && !g.versie.ingetrokken())
            .collect();
        op_volgorde(&mut zinnen);
        let mut p = self.pagina_uit(o, kop, &zinnen);
        let weg = self.merk(o, &mut p, &m.versies);
        Some(
            json!({"moment": self.moment(o, nr, m), "pagina": p, "weg": weg, "weggehaald": kop.versie.ingetrokken(), "laatste": nr == l.len()}),
        )
    }

    /// Zet bij elke zin wat deze versies ermee doen, en geeft de zinnen terug die van de pagina gaan.
    fn merk(&self, o: &Opslag, p: &mut Pagina, versies: &[&Gelezen]) -> Vec<Value> {
        for z in p.secties.iter_mut().flat_map(|s| &mut s.zinnen) {
            z.voorstel = versies
                .iter()
                .find(|g| g.versie.soort == Soort::Zin && g.hash == z.hash)
                .map(|g| self.hoe(o, &g.versie));
        }
        versies
            .iter()
            .filter(|g| g.versie.soort == Soort::Zin && g.versie.ingetrokken() && g.versie.pagina.as_deref() == Some(p.id.as_str()))
            .map(|g| {
                let oud = self.vorige(o, &g.versie).unwrap_or(g);
                json!({"id": g.versie.plek, "orde": g.versie.veld("sectieorde"), "tekst": self.ingevuld(&oud.versie), "reden": g.versie.veld("ingetrokken")})
            })
            .collect()
    }

    /// De artikelen zoals ze eruitzien als dit voorstel erdoor komt. Er wordt niets geschreven.
    pub fn voorbeeld(&self, o: &Opslag, voorstel: &str) -> Option<Value> {
        let iri = o.p.voorstel(voorstel);
        let l: Vec<(&String, &Gelezen)> = self
            .versies
            .iter()
            .filter(|(i, g)| g.voorstel == iri && self.status.get(*i).is_some_and(|s| s == GESTELD))
            .collect();
        if l.is_empty() {
            return None;
        }
        let mut straks = self.clone();
        for (i, g) in &l {
            if let Some(b) = &g.versie.basis {
                straks.status.insert(
                    o.p.versie(g.versie.soort, &g.versie.plek, b),
                    VERVALLEN.into(),
                );
            }
            straks.status.insert(i.to_string(), GOED.into());
        }
        let versies: Vec<&Gelezen> = l.iter().map(|x| x.1).collect();
        let ids: BTreeSet<&str> = versies
            .iter()
            .filter_map(|g| g.versie.pagina.as_deref())
            .collect();
        let paginas: Vec<Value> = ids
            .into_iter()
            .map(|id| {
                let kop = straks.geldend(Soort::Kop, id);
                let mut p = match kop.filter(|k| !k.versie.ingetrokken()) {
                    Some(k) => straks.pagina_uit(o, k, &straks.zinnen(id)),
                    None => return json!({"id": id, "titel": self.titel_van(id), "weggehaald": true}),
                };
                let weg = straks.merk(o, &mut p, &versies);
                let kop = versies
                    .iter()
                    .find(|g| g.versie.soort == Soort::Kop && g.versie.plek == id)
                    .map(|g| self.kopverschil(o, &g.versie))
                    .unwrap_or_default();
                json!({"id": id, "titel": p.titel, "pagina": p, "weg": weg, "kop": kop, "nieuw": self.geldend(Soort::Kop, id).is_none_or(|k| k.versie.ingetrokken())})
            })
            .collect();
        Some(json!({"id": voorstel, "paginas": paginas}))
    }

    fn deel(&self, o: &Opslag, wie: &Wie, iri: &str, g: &Gelezen) -> Value {
        let v = &g.versie;
        let c = self.controleer(v).unwrap_or(crate::tekst::Controle {
            ok: false,
            bron: false,
            cijfers: vec![],
            reden: "Het citaat bestaat niet meer.".into(),
        });
        let kant = |k: &str| {
            v.steun
                .iter()
                .filter(|s| s.kant == k)
                .map(|s| s.claim.clone())
                .collect::<Vec<_>>()
        };
        json!({
            "hash": g.hash, "soort": v.soort, "plek": v.plek, "pagina": v.pagina, "sectie": self.kop_van(v), "hoe": self.hoe(o, v), "vorm": v.veld("vorm"), "eigen": v.eigen(), "kop": if v.soort == Soort::Kop && !v.ingetrokken() { self.kopverschil(o, v) } else { vec![] }, "tekst": self.leesbaar(v), "ruw": v.veld("tekst"), "claims": kant("voor"), "tegen": kant("tegen"),
            "oud": self.vorige(o, v).map(|x| self.leesbaar(&x.versie)), "ingetrokken": v.veld("ingetrokken"), "geteld": !v.veld("reeks").is_empty(),
            "oordeel": g.oordeel.oordeel, "toelichting": g.oordeel.toelichting, "controle": c,
            "leesnodig": g.leesnodig(),
            "bezwaar": o.bezwaar(wie, self, iri, g, true).map(|f| f.tekst),
        })
    }

    fn wachtrij(&self, o: &Opslag, wie: &Wie) -> Vec<Value> {
        let mut per: BTreeMap<&str, Vec<(&String, &Gelezen)>> = BTreeMap::new();
        for (iri, g) in self
            .versies
            .iter()
            .filter(|(i, _)| self.status.get(*i).is_some_and(|s| s == GESTELD))
        {
            per.entry(g.voorstel.rsplit('/').next().unwrap_or_default())
                .or_default()
                .push((iri, g));
        }
        per.into_iter().map(|(id, mut l)| {
            let g = |v: &Gelezen, x: &str| v.versie.veld(x).parse::<f64>().unwrap_or(0.0);
            l.sort_by(|a, b| (a.1.versie.soort, g(a.1, "sectieorde"), g(a.1, "orde")).partial_cmp(&(b.1.versie.soort, g(b.1, "sectieorde"), g(b.1, "orde"))).unwrap_or(std::cmp::Ordering::Equal));
            let v = self.voorstellen.get(id).cloned().unwrap_or_default();
            let w = self.wissel(l[0].0, GESTELD);
            let wat = l[0].1.versie.pagina.as_deref().map(|p| {
                let nieuw = l.iter().find(|x| x.1.versie.soort == Soort::Kop && x.1.versie.plek == p).map(|x| x.1.versie.veld("titel").to_string());
                nieuw.unwrap_or_else(|| self.titel_van(p))
            }).unwrap_or_else(|| "Verbanden".into());
            let paginas: BTreeSet<&str> = l.iter().filter_map(|x| x.1.versie.pagina.as_deref()).collect();
            json!({"id": id, "paginas": paginas, "aanleiding": v.aanleiding, "reden": v.reden, "soort": v.soort, "door": w.map(|w| self.naam(&w.wie)), "zelf": w.is_some_and(|w| w.wie == wie.iri(&o.p.tenant)), "op": w.map(|w| w.op.clone()), "titel": wat,
                   "delen": l.iter().map(|(i, g)| self.deel(o, wie, i, g)).collect::<Vec<_>>()})
        }).collect()
    }

    /// De geschiedenis, nieuwste eerst. Wat in één besluit is goedgekeurd, staat als één regel.
    pub fn logboek(&self, o: &Opslag) -> Vec<Value> {
        let mut groepen: Vec<(&str, &str, &Wissel, Vec<&Gelezen>)> = Vec::new();
        for w in &self.wissels {
            let Some(g) = self.versies.get(&w.versie) else {
                continue;
            };
            // Een vervangen versie staat al bij haar opvolger; alleen een afgewezen voorstel krijgt een eigen regel.
            if w.naar == GESTELD || (w.naar == VERVALLEN && self.wissel(&w.versie, GOED).is_some())
            {
                continue;
            }
            match groepen.last_mut() {
                Some((v, n, l, gs))
                    if *v == g.voorstel
                        && *n == w.naar
                        && l.wie == w.wie
                        && samen(&l.op, &w.op) =>
                {
                    gs.push(g)
                }
                _ => groepen.push((&g.voorstel, &w.naar, w, vec![g])),
            }
        }
        groepen.into_iter().rev().map(|(_, naar, w, gs)| {
            let v = &gs[0].versie;
            let waar = v.pagina.as_deref().map_or_else(|| "de verbanden".to_string(), |p| self.titel_van(p));
            let een = gs.len() == 1;
            // Van een kop staat er wat er anders werd, niet alles wat gelijk bleef.
            let kop = if een && v.soort == Soort::Kop && !v.ingetrokken() && self.vorige(o, v).is_some() { self.kopverschil(o, v) } else { vec![] };
            let regels = |k: &str| kop.iter().map(|x| format!("{}: {}", x["veld"].as_str().unwrap_or_default(), x[k].as_str().unwrap_or_default())).collect::<Vec<_>>().join(". ");
            json!({"pagina": v.pagina,
                "op": w.op, "door": self.naam(&w.wie), "besluit": if naar == GOED { "goed" } else { "af" }, "waar": waar, "aantal": gs.len(), "reden": w.reden,
                "van": if kop.is_empty() { een.then(|| self.vorige(o, v).map(|x| self.leesbaar(&x.versie))).flatten() } else { Some(regels("oud")) },
                "naar": if kop.is_empty() { een.then(|| self.leesbaar(v)) } else { Some(regels("nu")) },
                "terug": (een && naar == GOED && v.soort == Soort::Zin && self.geldend(v.soort, &v.plek).is_some_and(|g| g.hash == gs[0].hash)).then(|| json!({"soort": v.soort, "plek": v.plek})),
            })
        }).collect()
    }

    /// Hoe vaak een mens besloot zoals de keurder. Dit is de enige meting van de keurder op echt werk.
    pub fn keuring(&self) -> BTreeMap<&str, [usize; 2]> {
        let mut uit: BTreeMap<&str, [usize; 2]> = BTreeMap::new();
        for (iri, g) in &self.versies {
            if g.oordeel.oordeel.is_empty() || g.versie.ingetrokken() {
                continue;
            }
            let goed = self.wissel(iri, GOED).is_some();
            if goed || self.wissel(iri, VERVALLEN).is_some() {
                uit.entry(g.oordeel.oordeel.as_str()).or_default()[usize::from(!goed)] += 1;
            }
        }
        uit
    }

    /// Alle meldingen met het artikel erbij. Een antwoord wijst naar de melding waar het gesprek mee begon.
    fn gesprekken(&self) -> Vec<Value> {
        self.meldingen
            .iter()
            .map(|m| {
                let zin = (m.over == "zin")
                    .then(|| {
                        self.geldend(Soort::Zin, &m.plek).or_else(|| {
                            self.versies
                                .values()
                                .find(|g| g.versie.soort == Soort::Zin && g.versie.plek == m.plek)
                        })
                    })
                    .flatten();
                let mut j = json!(m);
                j["pagina"] = match zin {
                    Some(z) => json!(z.versie.pagina),
                    None if m.over == "artikel" => json!(m.plek),
                    None => Value::Null,
                };
                j["zin"] = json!(zin.map(|z| kaal(&self.ingevuld(&z.versie))));
                j
            })
            .collect()
    }

    pub fn model(&self, o: &Opslag, wie: &Wie) -> Value {
        let verband = |g: &&Gelezen| json!({"id": g.versie.plek, "hash": g.hash, "van": g.versie.veld("van"), "soort": g.versie.veld("verband"), "naar": g.versie.veld("naar"), "claims": g.versie.claims(), "oordeel": g.oordeel.oordeel});
        let strijd = |g: &&Gelezen| {
            let kant = |k: &str| {
                g.versie
                    .steun
                    .iter()
                    .filter(|s| s.kant == k)
                    .map(|s| s.claim.clone())
                    .collect::<Vec<_>>()
            };
            json!({"id": g.versie.plek, "hash": g.hash, "vraag": g.versie.veld("vraag"), "stand": g.versie.veld("stand"), "uitleg": g.versie.veld("uitleg"), "labels": [g.versie.veld("label_voor"), g.versie.veld("label_tegen")], "voor": kant("voor"), "tegen": kant("tegen")})
        };
        let rol = ["beoordelaar", "redacteur"]
            .into_iter()
            .find(|r| wie.heeft(r))
            .unwrap_or("lezer");
        json!({
            "kb": o.p.kb, "titel": self.titel, "beschrijving": self.beschrijving,
            "ik": {"id": wie.id, "naam": wie.naam, "rol": rol},
            "werken": self.werken, "claims": self.claims, "paginas": self.paginas(o),
            "relaties": self.alles(Soort::Verband).iter().map(verband).collect::<Vec<_>>(), "tegenspraken": self.alles(Soort::Tegenspraak).iter().map(strijd).collect::<Vec<_>>(),
            "gewenst": self.gewenst().iter().map(|g| json!({"id": g, "titel": self.titel_van(g)})).collect::<Vec<_>>(),
            "voorstellen": self.wachtrij(o, wie), "meldingen": self.gesprekken(),
            "keuring": self.keuring().iter().map(|(k, [goed, af])| (k.to_string(), json!({"goed": goed, "af": af}))).collect::<serde_json::Map<_, _>>(),
            "log": self.logboek(o), "geknoeid": self.geknoeid().iter().map(|g| json!({"soort": g.versie.soort, "plek": g.versie.plek, "waar": g.versie.pagina.as_deref().map(|p| self.titel_van(p)), "tekst": kaal(g.versie.veld("tekst"))})).collect::<Vec<_>>(),
        })
    }
}
