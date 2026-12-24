//! Hulp voor de proeven tegen de echte stapel. Zet eerst `lokaal/stapel.sh start` aan en laad `lokaal/stapel.sh env`.
#![allow(dead_code)]
use scholar_wiki::{besluit::*, ig::Ig, model::*, opslag::*, Fout, Uitkomst};
use std::collections::BTreeMap;

pub fn env(n: &str) -> String {
    std::env::var(n).unwrap_or_else(|_| panic!("{n} ontbreekt: eval \"$(lokaal/stapel.sh env)\""))
}
pub fn bestand(n: &str) -> String {
    std::fs::read_to_string(env(n)).expect(n).trim().to_string()
}
pub async fn persoon(id: &str) -> Wie {
    let url = env("WIKI_PROEFLOGIN");
    let h = reqwest::Client::new();
    let t: serde_json::Value = h
        .get(format!("{url}/token/{id}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let l: Vec<serde_json::Value> = h
        .get(format!("{url}/personen"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let p = l.into_iter().find(|p| p["id"] == id).unwrap();
    Wie {
        id: id.into(),
        naam: p["naam"].as_str().unwrap().into(),
        rollen: vec![format!("wiki:{}", p["rol"].as_str().unwrap())],
        mens: true,
        token: t["token"].as_str().unwrap().into(),
    }
}

/// Elke proef krijgt een eigen kennisbank, zodat ze tegelijk kunnen draaien.
pub async fn opslag() -> Opslag {
    let tenant = env("WIKI_TENANT");
    let b = Besluiter::new(
        Ig::new(&env("WIKI_IG_URL")),
        &env("WIKI_BESLUIT_URL"),
        bestand("WIKI_APP_SLEUTEL"),
        &tenant,
    );
    let dienst = Wie {
        id: DIENST.into(),
        naam: "Wiki".into(),
        rollen: vec![],
        mens: false,
        token: bestand("WIKI_DIENST_TOKEN"),
    };
    let o = Opslag {
        p: Plaats {
            tenant,
            kb: format!("proef-{}", &uuid::Uuid::new_v4().simple().to_string()[..10]),
        },
        b,
        dienst,
    };
    o.b.activeer(&bestand("WIKI_BEHEER_TOKEN"))
        .await
        .expect("release activeren");
    let werk = Werk {
        id: "nlr-1".into(),
        instituut: "NLR".into(),
        titel: "Destination 2050".into(),
        jaar: 2025,
        url: "https://example.org/1".into(),
        ..Default::default()
    };
    let c = |id: &str, citaat: &str| Claim {
        id: id.into(),
        werk: "nlr-1".into(),
        pagina: 1,
        citaat: citaat.into(),
        taal: "en".into(),
        groep: "D2050".into(),
        ..Default::default()
    };
    let blad = "The hydrogen aircraft uses 30% less energy on average. Emissions fall by 90% net in 2050. The aircraft flies from 2040 onwards.";
    let weg = o
        .bronnen(
            Some(("Proef", "Een kennisbank voor een proef.")),
            &[werk],
            &[
                c("ene", "uses 30% less energy on average"),
                c("net", "Emissions fall by 90% net in 2050."),
                c("jaar", "The aircraft flies from 2040 onwards."),
                c("vals", "Emissions fall by 95% net in 2050."),
            ],
            |_, p| (p == 1).then(|| blad.to_string()),
        )
        .await
        .expect("bronnen");
    assert_eq!(
        weg,
        ["vals"],
        "een citaat dat niet op de bladzijde staat, valt af"
    );
    let kop = Wijziging {
        soort: Soort::Kop,
        plek: Some("vliegen".into()),
        pagina: None,
        velden: velden(&[
            ("titel", "Vliegen"),
            ("beschrijving", "Over vliegen."),
            ("type", "Begrip"),
        ]),
        steun: vec![],
        basis: None,
    };
    let id = stel_voor(&o, &o.dienst, vec![kop], "ongekeurd")
        .await
        .unwrap();
    keur(&o, &persoon("bea").await, &id, false).await.unwrap();
    o
}

pub fn velden(l: &[(&str, &str)]) -> BTreeMap<String, String> {
    l.iter()
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect()
}
pub fn zin(plek: &str, tekst: &str, claims: &[&str], basis: Option<String>) -> Wijziging {
    Wijziging {
        soort: Soort::Zin,
        plek: Some(plek.into()),
        pagina: Some("vliegen".into()),
        velden: velden(&[
            ("tekst", tekst),
            ("sectie", "Wat"),
            ("sectieorde", "1"),
            ("orde", "1"),
        ]),
        steun: steun(&claims.iter().map(|c| c.to_string()).collect::<Vec<_>>()),
        basis,
    }
}
pub fn oordeel(s: &str) -> Oordeel {
    Oordeel {
        oordeel: s.into(),
        toelichting: String::new(),
    }
}
pub const KEURDER: &str = "https://id.indentia.ai/identity/agent/demo/wiki-keurder";

pub async fn stel_voor(
    o: &Opslag,
    wie: &Wie,
    w: Vec<Wijziging>,
    uitslag: &str,
) -> Uitkomst<String> {
    let st = o.lees(&wie.token).await?;
    let r = Verzoek {
        aanleiding: "Proef".into(),
        reden: "Omdat het kan".into(),
        soort: String::new(),
        citaten: vec![],
        wijzigingen: w,
    };
    let v = o.versies(&st, &r)?;
    o.stel_voor(wie, &st, &r, &v, &vec![oordeel(uitslag); v.len()], KEURDER)
        .await
}
pub async fn keur(o: &Opslag, wie: &Wie, id: &str, gelezen: bool) -> Uitkomst<()> {
    let st = o.lees(&wie.token).await?;
    o.keur_goed(wie, &st, id, None, gelezen).await
}
#[track_caller]
pub fn nee<T>(r: Uitkomst<T>, status: u16, deel: &str) -> Fout {
    let f = r.err().expect("dit had geweigerd moeten worden");
    assert!(
        f.status == status && f.tekst.contains(deel),
        "verwacht {status} met '{deel}', kreeg {f}"
    );
    f
}
