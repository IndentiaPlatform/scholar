use anyhow::Context;
use scholar_wiki::{
    api::*, besluit::*, ig::Ig, keurder::Taalmodel, model::*, okf, opslag::*, schrijver::*,
    sleutels,
};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::Arc;

const HULP: &str = "scholar-wiki sleutels <map>                                    maakt verse sleutels voor database, besluitdienst en motor
scholar-wiki release                                  zet ontologie en vormen actief in IndentiaDB
scholar-wiki laad <bronstand.json> <wiki.json> <oordeel.json>  legt een bestaande wiki voor als voorstellen van de machine
scholar-wiki maak <onderwerp> <werk-id> [werk-id ...]          schrijft een artikel uit publicaties en legt het voor
scholar-wiki okf <map>                                         schrijft de OKF-bundel
scholar-wiki serve                                             start de site

Instellingen staan in de omgeving (WIKI_*); zie wiki/README.md. Geheimen komen uit een bestand of uit de omgeving.";

fn env(n: &str) -> anyhow::Result<String> {
    std::env::var(n)
        .ok()
        .filter(|v| !v.is_empty())
        .with_context(|| format!("{n} ontbreekt"))
}
/// Een geheim staat in een bestand (Kubernetes-secret, lokaal) of rechtstreeks in de omgeving.
fn geheim(n: &str) -> anyhow::Result<String> {
    let v = env(n)?;
    Ok(if v.starts_with('/') {
        std::fs::read_to_string(&v)
            .with_context(|| v.clone())?
            .trim()
            .to_string()
    } else {
        v
    })
}
fn json(pad: &str) -> anyhow::Result<Value> {
    serde_json::from_str(&std::fs::read_to_string(pad).with_context(|| pad.to_string())?)
        .with_context(|| pad.to_string())
}

fn opslag() -> anyhow::Result<Opslag> {
    let tenant = env("WIKI_TENANT")?;
    let b = Besluiter::new(
        Ig::new(&env("WIKI_IG_URL")?),
        &env("WIKI_BESLUIT_URL")?,
        geheim("WIKI_APP_SLEUTEL")?,
        &tenant,
    );
    let dienst = Wie {
        id: DIENST.into(),
        naam: "Wiki".into(),
        rollen: vec![],
        mens: false,
        token: geheim("WIKI_DIENST_TOKEN")?,
    };
    Ok(Opslag {
        p: Plaats {
            tenant,
            kb: env("WIKI_KB").unwrap_or_else(|_| "scholar".into()),
        },
        b,
        dienst,
    })
}

fn kast() -> anyhow::Result<Bronkast> {
    env("WIKI_BRONNEN").map_or(Ok(Bronkast::default()), |p| {
        Bronkast::lees(&p).with_context(|| p)
    })
}

/// Zet een wiki uit de proef om in voorstellen: één per artikel en één voor de verbanden.
async fn laad(
    o: &Opslag,
    kast: &Bronkast,
    bron: &Value,
    w: &Value,
    oordelen: BTreeMap<String, Oordeel>,
) -> anyhow::Result<()> {
    anyhow::ensure!(
        env("WIKI_BRONNEN").is_ok(),
        "zet WIKI_BRONNEN: zonder de bladzijden is geen citaat na te kijken"
    );
    let s = |v: &Value| v.as_str().unwrap_or_default().to_string();
    let werken: Vec<Werk> = serde_json::from_value(Value::Array(
        bron["werken"]
            .as_object()
            .context("werken")?
            .values()
            .cloned()
            .collect(),
    ))?;
    let claims: Vec<Claim> = serde_json::from_value(Value::Array(
        bron["claims"]
            .as_object()
            .context("claims")?
            .values()
            .cloned()
            .collect(),
    ))?;
    let st = o.lees(&o.dienst.token).await?;
    anyhow::ensure!(st.versies.is_empty(), "deze kennisbank is niet leeg");
    let werken: Vec<Werk> = werken
        .into_iter()
        // De bronkast weet hoe Scholar deze publicatie noemt.
        .map(|w| kast.0.get(&w.id).map_or(w, |b| b.werk.clone()))
        .collect();
    let weg = o
        .bronnen(
            Some((&s(&w["titel"]), &s(&w["beschrijving"]))),
            &werken,
            &claims,
            |w, p| kast.bladzijde(w, p),
        )
        .await?;
    anyhow::ensure!(
        weg.is_empty(),
        "deze citaten staan niet letterlijk in de bron: {weg:?}"
    );
    println!(
        "{} publicaties en {} citaten, alle letterlijk teruggevonden",
        werken.len(),
        claims.len()
    );
    let lijst = |v: &Value| {
        v.as_array()
            .into_iter()
            .flatten()
            .map(s)
            .collect::<Vec<_>>()
    };
    let velden = |l: &[(&str, String)]| {
        l.iter()
            .filter(|x| !x.1.is_empty())
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect::<BTreeMap<_, _>>()
    };
    let mut verzoeken: Vec<(String, Vec<Wijziging>)> = Vec::new();
    for p in w["paginas"].as_array().context("paginas")? {
        let id = s(&p["id"]);
        let mut l = vec![Wijziging {
            soort: Soort::Kop,
            plek: Some(id.clone()),
            pagina: None,
            velden: velden(&[
                ("titel", s(&p["titel"])),
                ("beschrijving", s(&p["beschrijving"])),
                ("type", s(&p["type"])),
            ]),
            steun: vec![],
            basis: None,
        }];
        for (i, sec) in p["secties"].as_array().into_iter().flatten().enumerate() {
            for (n, z) in sec["zinnen"].as_array().into_iter().flatten().enumerate() {
                l.push(Wijziging {
                    soort: Soort::Zin,
                    plek: Some(s(&z["id"])),
                    pagina: Some(id.clone()),
                    velden: velden(&[
                        ("tekst", s(&z["tekst"])),
                        ("sectie", s(&sec["kop"])),
                        ("sectieorde", (i + 1).to_string()),
                        ("orde", (n + 1).to_string()),
                        ("telling", s(&z["bereken"])),
                        ("reeks", s(&z["reeks"])),
                    ]),
                    steun: steun(&lijst(&z["claims"])),
                    basis: None,
                });
            }
        }
        verzoeken.push(("Nieuw artikel".into(), l));
    }
    let mut l = Vec::new();
    for (i, r) in w["relaties"].as_array().into_iter().flatten().enumerate() {
        l.push(Wijziging {
            soort: Soort::Verband,
            plek: Some(format!("r{}", i + 1)),
            pagina: None,
            velden: velden(&[
                ("van", s(&r["van"])),
                ("verband", s(&r["soort"])),
                ("naar", s(&r["naar"])),
            ]),
            steun: steun(&lijst(&r["claims"])),
            basis: None,
        });
    }
    for t in w["tegenspraken"].as_array().into_iter().flatten() {
        let kant = |k: &str| {
            lijst(&t[k])
                .into_iter()
                .map(|c| Steun {
                    claim: c,
                    kant: k.into(),
                })
                .collect::<Vec<_>>()
        };
        l.push(Wijziging {
            soort: Soort::Tegenspraak,
            plek: Some(s(&t["id"])),
            pagina: None,
            velden: velden(&[
                ("vraag", s(&t["vraag"])),
                ("stand", s(&t["stand"])),
                ("uitleg", s(&t["uitleg"])),
                ("label_voor", s(&t["labels"][0])),
                ("label_tegen", s(&t["labels"][1])),
            ]),
            steun: [kant("voor"), kant("tegen")].concat(),
            basis: None,
        });
    }
    verzoeken.push(("Verbanden en tegenspraken".into(), l));
    let st = o.lees(&o.dienst.token).await?;
    for (aanleiding, wijzigingen) in verzoeken {
        let r = Verzoek {
            aanleiding,
            reden: format!("Gemaakt uit {} publicaties.", werken.len()),
            soort: "bron".into(),
            citaten: vec![],
            wijzigingen,
        };
        let vs = o.versies(&st, &r)?;
        let os: Vec<Oordeel> = vs.iter().map(|v| oordeel_of(&oordelen, &v.plek)).collect();
        let id = o
            .stel_voor(
                &o.dienst,
                &st,
                &r,
                &vs,
                &os,
                "https://id.indentia.ai/identity/agent/demo/wiki-keurder-proef",
            )
            .await?;
        println!(
            "voorstel {id}: {} met {} onderdelen",
            r.aanleiding,
            vs.len()
        );
    }
    Ok(())
}

async fn serve(o: Opslag) -> anyhow::Result<()> {
    let adres = env("WIKI_ADRES").unwrap_or_else(|_| "127.0.0.1:7499".into());
    let proeflogin = env("WIKI_PROEFLOGIN").ok();
    // De proeflogin geeft iedereen een token. Zo'n site mag nooit van buiten bereikbaar zijn.
    anyhow::ensure!(
        proeflogin.is_none() || adres.starts_with("127.0.0.1:"),
        "met een proeflogin luistert de kennisbank alleen op 127.0.0.1"
    );
    let mut poort = Poort::new(
        env("WIKI_ISSUER")?,
        env("WIKI_JWKS_URL")?,
        env("WIKI_PUBLIEK").unwrap_or_else(|_| "scholar-wiki".into()),
    );
    poort.iedereen_leest = env("WIKI_IEDEREEN_LEEST").is_ok_and(|v| v == "1");
    let a = App {
        o,
        m: Taalmodel::uit_omgeving(),
        kast: kast()?,
        poort,
        proeflogin,
        werk: Arc::default(),
    };
    println!(
        "kennisbank op http://{adres}/, {} publicaties, {}",
        a.kast.0.len(),
        if a.m.is_er() {
            "met taalmodel"
        } else {
            "zonder taalmodel: de beoordelaar leest elk citaat"
        }
    );
    axum::serve(tokio::net::TcpListener::bind(&adres).await?, router(a)).await?;
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let a: Vec<&str> = a.iter().map(String::as_str).collect();
    match a.as_slice() {
        ["sleutels", map] => sleutels::maak(std::path::Path::new(map), &env("WIKI_TENANT")?)?,
        ["release"] => println!(
            "actief: {}",
            opslag()?.b.activeer(&geheim("WIKI_BEHEER_TOKEN")?).await?
        ),
        ["laad", bron, wiki, oordeel] => {
            laad(
                &opslag()?,
                &kast()?,
                &json(bron)?,
                &json(wiki)?,
                serde_json::from_value(json(oordeel)?)?,
            )
            .await?
        }
        ["maak", onderwerp, werken @ ..] => {
            let (o, m) = (opslag()?, Meter::default());
            let r = maak(
                &o,
                &Taalmodel::uit_omgeving(),
                &kast()?,
                &werken.iter().map(|w| w.to_string()).collect::<Vec<_>>(),
                onderwerp,
                &m,
            )
            .await;
            let v = m.lock().unwrap_or_else(|e| e.into_inner()).clone();
            v.regels.iter().for_each(|r| println!("{r}"));
            v.weg.iter().for_each(|w| println!("  afgevallen: {w}"));
            println!("voorstel {}", r?);
        }
        ["okf", map] => {
            let o = opslag()?;
            let b = okf::bundel(&o.lees(&o.dienst.token).await?, &o);
            for (naam, t) in &b {
                let p = std::path::Path::new(map).join(naam);
                std::fs::create_dir_all(p.parent().context("map")?)?;
                std::fs::write(p, t)?;
            }
            println!("{} bestanden in {map}", b.len());
        }
        ["serve"] => serve(opslag()?).await?,
        _ => println!("{HULP}"),
    }
    Ok(())
}
