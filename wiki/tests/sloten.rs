//! De sloten, stuk voor stuk, tegen een echte IndentiaDB en de echte besluitdienst. Waar het kan slaat een proef de
//! controles van de toepassing over en gaat rechtstreeks naar de database.
mod hulp;
use hulp::*;
use scholar_wiki::{besluit::*, model::*, opslag::*, pagina::*, rdf::*, schrijver::Bronkast};

const W5: &str = "Het toestel verbruikt 30 procent minder energie.";

/// Schrijft een goedkeuring zonder één controle van de toepassing. Wat overblijft, is de database zelf.
async fn forceer(
    o: &Opslag,
    wie: &Wie,
    iri: &str,
    plek: &str,
    eigenaar: &str,
    extra: Vec<Feit>,
) -> scholar_wiki::Uitkomst<serde_json::Value> {
    forceer_in(o, wie, iri, plek, eigenaar, "vliegen", extra).await
}
async fn forceer_in(
    o: &Opslag,
    wie: &Wie,
    iri: &str,
    plek: &str,
    eigenaar: &str,
    pagina: &str,
    extra: Vec<Feit>,
) -> scholar_wiki::Uitkomst<serde_json::Value> {
    let m = uuid::Uuid::now_v7().to_string();
    let (mut erbij, eraf) = statuswissel(
        &o.p,
        iri,
        Some(GESTELD),
        GOED,
        &wie.iri(&o.p.tenant),
        "Buitenom",
        &commit_iri(&o.p.tenant, &m),
    );
    erbij.push(Feit {
        graaf: o.p.graaf(Some(pagina)),
        s: plek.into(),
        p: format!("{IDOC}currentVersion"),
        o: Obj::Iri(iri.into()),
    });
    erbij.extend(extra);
    o.b.leg_vast(
        wie,
        &Handeling {
            actie: "wiki.voorstel.goedkeuren",
            soort: "KnowledgeProposal",
            doel: iri,
            eigenaar,
            reden: "Buitenom",
        },
        &m,
        &Patch {
            erbij,
            eraf,
            ..Default::default()
        },
    )
    .await
}
/// Een voorstel dat de toepassing zelf nooit zou aannemen.
async fn plaats_ongezien(o: &Opslag, wie: &Wie, v: &Versie, uitslag: &str) -> (String, String) {
    let st = o.lees(&wie.token).await.unwrap();
    let r = Verzoek {
        aanleiding: "Buitenom".into(),
        reden: "Buitenom".into(),
        soort: String::new(),
        citaten: vec![],
        wijzigingen: vec![],
    };
    o.stel_voor(
        wie,
        &st,
        &r,
        std::slice::from_ref(v),
        &[oordeel(uitslag)],
        KEURDER,
    )
    .await
    .expect("het voorstel zelf mag er staan");
    (v.iri(&o.p), v.plek_iri(&o.p))
}
fn los(tekst: &str, claims: &[&str]) -> Versie {
    let w = zin("los", tekst, claims, None);
    Versie {
        soort: w.soort,
        plek: "los".into(),
        pagina: w.pagina,
        velden: w.velden,
        steun: w.steun,
        basis: None,
    }
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn van_voorstel_naar_pagina_en_terug() {
    let (o, rob, bea) = (opslag().await, persoon("rob").await, persoon("bea").await);
    let id = stel_voor(&o, &o.dienst, vec![zin("w5", W5, &["ene"], None)], "steunt")
        .await
        .unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    assert!(
        st.alles(Soort::Zin).is_empty(),
        "een voorstel staat op geen enkele pagina"
    );
    assert_eq!(
        (st.titel.as_str(), st.claims.len(), st.werken.len()),
        ("Proef", 3, 1)
    );
    keur(&o, &bea, &id, false).await.unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    let z = st.zinnen("vliegen");
    assert_eq!((z.len(), z[0].versie.veld("tekst")), (1, W5));
    let eerste = z[0].hash.clone();
    assert_eq!(
        st.naam(&st.wissel(&z[0].versie.iri(&o.p), GOED).unwrap().wie),
        "Bea"
    );

    let t2 = "Het toestel verbruikt gemiddeld 30 procent minder energie.";
    let id = stel_voor(
        &o,
        &rob,
        vec![zin("w5", t2, &["ene"], Some(eerste.clone()))],
        "steunt",
    )
    .await
    .unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    let nu = st.geldend(Soort::Zin, "w5").unwrap();
    assert_eq!(nu.versie.veld("tekst"), t2);
    let oud = o.p.versie(Soort::Zin, "w5", &eerste);
    assert_eq!(
        st.status[&oud], VERVALLEN,
        "de oude versie blijft bewaard en geldt niet meer"
    );
    // Terugdraaien is een gewoon voorstel met de oude tekst.
    let id = stel_voor(
        &o,
        &rob,
        vec![zin("w5", W5, &["ene"], Some(nu.hash.clone()))],
        "steunt",
    )
    .await
    .unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    assert_eq!(
        o.lees(&rob.token)
            .await
            .unwrap()
            .geldend(Soort::Zin, "w5")
            .unwrap()
            .versie
            .veld("tekst"),
        W5
    );
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn de_toepassing_houdt_tegen_wat_niet_klopt() {
    let (o, lot, rob, bea, bram) = (
        opslag().await,
        persoon("lot").await,
        persoon("rob").await,
        persoon("bea").await,
        persoon("bram").await,
    );
    nee(
        stel_voor(
            &o,
            &rob,
            vec![zin(
                "w5",
                "Het toestel verbruikt 95 procent minder energie.",
                &["ene"],
                None,
            )],
            "steunt",
        )
        .await,
        422,
        "95 staat niet in het citaat",
    );
    nee(
        stel_voor(
            &o,
            &rob,
            vec![zin("w5", "Het toestel is zuinig.", &[], None)],
            "steunt",
        )
        .await,
        422,
        "geen citaat",
    );
    nee(
        stel_voor(&o, &rob, vec![zin("w5", W5, &["vals"], None)], "steunt").await,
        422,
        "bestaat niet",
    );
    nee(
        stel_voor(&o, &lot, vec![zin("w5", W5, &["ene"], None)], "steunt").await,
        403,
        "deze rol mag dit niet",
    );
    let eigen = stel_voor(&o, &bea, vec![zin("w5", W5, &["ene"], None)], "ongekeurd")
        .await
        .unwrap();
    nee(keur(&o, &bea, &eigen, true).await, 403, "zelf voorgesteld");
    nee(
        keur(&o, &rob, &eigen, true).await,
        403,
        "Alleen een beoordelaar",
    );
    nee(
        keur(&o, &bram, &eigen, false).await,
        422,
        "citaat hebt gelezen",
    );
    keur(&o, &bram, &eigen, true).await.unwrap();
    let st = o.lees(&lot.token).await.unwrap();
    let z = st.geldend(Soort::Zin, "w5").unwrap();
    assert_eq!(
        z.gelezen_door,
        [bram.iri(&o.p.tenant)],
        "wie het citaat las, staat erbij"
    );
    // Twee voorstellen op dezelfde zin: het tweede is na goedkeuring van het eerste achterhaald.
    let a = stel_voor(
        &o,
        &rob,
        vec![zin(
            "w5",
            "Dit toestel verbruikt 30 procent minder.",
            &["ene"],
            Some(z.hash.clone()),
        )],
        "steunt",
    )
    .await
    .unwrap();
    let b = stel_voor(
        &o,
        &rob,
        vec![zin(
            "w5",
            "Het verbruik daalt met 30 procent.",
            &["ene"],
            Some(z.hash.clone()),
        )],
        "steunt",
    )
    .await
    .unwrap();
    keur(&o, &bea, &a, false).await.unwrap();
    nee(
        keur(&o, &bea, &b, false).await,
        409,
        "veranderd sinds dit voorstel",
    );
    nee(
        stel_voor(
            &o,
            &rob,
            vec![zin(
                "w5",
                "Nog iets met 30 procent.",
                &["ene"],
                Some(z.hash.clone()),
            )],
            "steunt",
        )
        .await,
        409,
        "intussen veranderd",
    );
    let st = o.lees(&bea.token).await.unwrap();
    nee(o.wijs_af(&bea, &st, &b, None, " ").await, 422, "reden");
    nee(
        o.wijs_af(&rob, &st, &b, None, "Niet nodig").await,
        403,
        "deze rol mag dit niet",
    );
    o.wijs_af(&bea, &st, &b, None, "Te kort door de bocht")
        .await
        .unwrap();
    let st = o.lees(&bea.token).await.unwrap();
    assert!(st
        .wissels
        .iter()
        .any(|w| w.naar == VERVALLEN && w.reden == "Te kort door de bocht"));
    nee(
        o.keur_goed(&bea, &st, &b, None, true).await,
        409,
        "al besloten",
    );
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn de_database_weigert_ook_zonder_de_toepassing() {
    let (o, rob, bea, bram) = (
        opslag().await,
        persoon("rob").await,
        persoon("bea").await,
        persoon("bram").await,
    );
    let t = o.p.tenant.clone();
    // Een zin zonder citaat.
    let (v, plek) = plaats_ongezien(&o, &rob, &los("Er vliegt nog niets.", &[]), "steunt").await;
    nee(
        forceer(&o, &bea, &v, &plek, "rob", vec![]).await,
        422,
        "Een zin zonder citaat",
    );
    // Een zin die het citaat niet dekt, en die niemand las. Iemand anders als lezer opvoeren helpt niet.
    let (v, plek) = plaats_ongezien(&o, &rob, &los("Het toestel is mooi.", &["ene"]), "niet").await;
    nee(
        forceer(&o, &bea, &v, &plek, "rob", vec![]).await,
        422,
        "niemand las het",
    );
    let gelezen = |wie: &Wie| {
        vec![Feit {
            graaf: o.p.graaf(Some("vliegen")),
            s: v.clone(),
            p: format!("{IDOC}readBy"),
            o: Obj::Iri(wie.iri(&t)),
        }]
    };
    nee(
        forceer(&o, &bea, &v, &plek, "rob", gelezen(&bram)).await,
        422,
        "niemand las het",
    );
    // De voorsteller keurt zelf goed en liegt tegen de besluitdienst over wie het voorstel deed.
    let (v2, plek2) = plaats_ongezien(&o, &bea, &los(W5, &["ene"]), "steunt").await;
    nee(
        forceer(&o, &bea, &v2, &plek2, "bea", vec![]).await,
        403,
        "eigen voorstel",
    );
    nee(
        forceer(&o, &bea, &v2, &plek2, "rob", vec![]).await,
        422,
        "keurt het niet zelf goed",
    );
    // De machine keurt goed. De besluitdienst weigert al; ook met een geldig besluit op naam van een mens lukt het niet.
    nee(
        forceer(&o, &o.dienst, &v2, &plek2, "rob", vec![]).await,
        403,
        "deze rol mag dit niet",
    );
    let vermomd = Wie {
        token: o.dienst.token.clone(),
        ..bram.clone()
    };
    let f = forceer(&o, &vermomd, &v2, &plek2, "bea", vec![])
        .await
        .unwrap_err();
    assert_eq!(f.status, 403, "{f}");
    // Een aanwijzer zonder goedkeuring.
    let m = uuid::Uuid::now_v7().to_string();
    let wijzer = Feit {
        graaf: o.p.graaf(Some("vliegen")),
        s: plek2.clone(),
        p: format!("{IDOC}currentVersion"),
        o: Obj::Iri(v2.clone()),
    };
    nee(
        o.b.leg_vast(
            &rob,
            &Handeling {
                actie: "wiki.voorstel.doen",
                soort: "KnowledgeProposal",
                doel: &v2,
                eigenaar: "rob",
                reden: "x",
            },
            &m,
            &Patch {
                erbij: vec![wijzer],
                ..Default::default()
            },
        )
        .await,
        422,
        "pas als een mens haar heeft goedgekeurd",
    );
    let st = o.lees(&rob.token).await.unwrap();
    assert!(st.alles(Soort::Zin).is_empty());
    // En langs de gewone weg kan dezelfde versie er wel op.
    forceer(&o, &bram, &v2, &plek2, "bea", vec![])
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn rechtstreeks_schrijven_publiceert_niets() {
    let (o, lot, rob, bea) = (
        opslag().await,
        persoon("lot").await,
        persoon("rob").await,
        persoon("bea").await,
    );
    let id = stel_voor(&o, &o.dienst, vec![zin("w5", W5, &["ene"], None)], "steunt")
        .await
        .unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    let id2 = stel_voor(
        &o,
        &rob,
        vec![zin(
            "w6",
            "De uitstoot daalt met 90 procent.",
            &["net"],
            None,
        )],
        "steunt",
    )
    .await
    .unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    let (goed, wacht) = (
        st.geldend(Soort::Zin, "w5").unwrap().versie.iri(&o.p),
        st.versies
            .iter()
            .find(|x| x.1.voorstel == o.p.voorstel(&id2))
            .unwrap()
            .0
            .clone(),
    );
    let (g, gov) = (o.p.graaf(Some("vliegen")), o.p.governance());
    // De status zelf aanpassen: geweigerd, voor iedereen.
    for wie in [&rob, &bea, &o.dienst] {
        let f = o.b.ig.update(&wie.token, &format!("DELETE DATA {{ GRAPH <{gov}> {{ <{wacht}> <{IGOV}assetStatus> <{GESTELD}> }} }} ; INSERT DATA {{ GRAPH <{gov}> {{ <{wacht}> <{IGOV}assetStatus> <{GOED}> }} }}")).await.unwrap_err();
        assert!(f.status >= 400 && f.status < 500, "{} kreeg {f}", wie.id);
    }
    // Een lezer schrijft nergens, en niemand anders dan de dienst schrijft een citaat.
    assert!(o
        .b
        .ig
        .update(
            &lot.token,
            &format!("INSERT DATA {{ GRAPH <{g}> {{ <{goed}> <{IDOC}text> \"x\" }} }}")
        )
        .await
        .is_err());
    assert!(o.b.ig.update(&bea.token, &format!("INSERT DATA {{ GRAPH <{}> {{ <https://id.indentia.ai/document/claim/demo/x> <{IDOC}quote> \"verzonnen\" }} }}", o.p.bronnen())).await.is_err());
    // De aanwijzer omzetten naar het wachtende voorstel: de lezer volgt de status, dus er verandert niets.
    let _ =
        o.b.ig
            .update(
                &rob.token,
                &format!(
                    "INSERT DATA {{ GRAPH <{g}> {{ <{}> <{IDOC}currentVersion> <{wacht}> }} }}",
                    o.p.plek(Soort::Zin, "w6")
                ),
            )
            .await;
    assert_eq!(o.lees(&lot.token).await.unwrap().zinnen("vliegen").len(), 1);
    // De tekst van een goedgekeurde zin veranderen: de hash klopt niet meer, dus de zin verdwijnt van de pagina.
    let r = o.b.ig.update(&rob.token, &format!("DELETE DATA {{ GRAPH <{g}> {{ <{goed}> <{IDOC}text> \"{W5}\" }} }} ; INSERT DATA {{ GRAPH <{g}> {{ <{goed}> <{IDOC}text> \"Het toestel verbruikt niets.\" }} }}")).await;
    let st = o.lees(&lot.token).await.unwrap();
    println!("rechtstreekse wijziging van de tekst: {r:?}");
    if r.is_ok() {
        assert!(
            st.zinnen("vliegen").is_empty(),
            "een vervalste tekst staat nooit op de pagina"
        );
        assert_eq!(st.geknoeid().len(), 1, "en de kennisbank meldt hem");
        // Herstel gaat langs dezelfde weg als elke andere wijziging.
        let basis = Some(st.geknoeid()[0].hash.clone());
        let id = stel_voor(&o, &rob, vec![zin("w5", W5, &["ene"], basis)], "steunt")
            .await
            .unwrap();
        keur(&o, &bea, &id, false).await.unwrap();
        let st = o.lees(&lot.token).await.unwrap();
        assert_eq!((st.zinnen("vliegen").len(), st.geknoeid().len()), (1, 0));
    }
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn een_lezer_meldt_en_een_redacteur_sluit() {
    let (o, lot, rob, bea) = (
        opslag().await,
        persoon("lot").await,
        persoon("rob").await,
        persoon("bea").await,
    );
    let id = stel_voor(&o, &o.dienst, vec![zin("w5", W5, &["ene"], None)], "steunt")
        .await
        .unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    let st = o.lees(&lot.token).await.unwrap();
    o.meld(
        &lot,
        &st,
        &Onderwerp::Zin("w5".into()),
        "Dit \"klopt\" niet <b>",
    )
    .await
    .unwrap();
    nee(
        o.meld(&lot, &st, &Onderwerp::Zin("w99".into()), "x").await,
        404,
        "niet meer",
    );
    let st = o.lees(&rob.token).await.unwrap();
    assert_eq!(
        (
            st.meldingen.len(),
            st.meldingen[0].tekst.as_str(),
            st.meldingen[0].door.as_str(),
            st.meldingen[0].plek.as_str()
        ),
        (1, "Dit \"klopt\" niet <b>", "Lot", "w5")
    );
    // Een antwoord hoort bij het gesprek, en een heel artikel kan ook onderwerp zijn.
    let begin = Onderwerp::Antwoord(st.meldingen[0].id.clone());
    o.meld(&rob, &st, &begin, "Ik kijk ernaar.").await.unwrap();
    o.meld(
        &lot,
        &st,
        &Onderwerp::Artikel("vliegen".into()),
        "Er mist iets over geluid.",
    )
    .await
    .unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    let vind = |t: &str| {
        st.meldingen
            .iter()
            .find(|m| m.tekst.starts_with(t))
            .unwrap()
    };
    assert_eq!(vind("Ik kijk").antwoord_op, vind("Dit").id);
    assert_eq!(
        (vind("Er mist").over.as_str(), vind("Er mist").plek.as_str()),
        ("artikel", "vliegen")
    );
    let eerste = vind("Dit").id.clone();
    nee(
        o.sluit(&lot, &st, &eerste).await,
        403,
        "deze rol mag dit niet",
    );
    o.sluit(&rob, &st, &eerste).await.unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    assert!(st.meldingen.iter().any(|m| m.id == eerste && m.gesloten));
    nee(o.meld(&lot, &st, &begin, "Nog iets").await, 409, "gesloten");
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn een_groot_artikel_gaat_in_stukken_en_blijft_heel() {
    let (o, bea) = (opslag().await, persoon("bea").await);
    let vol = |i: usize, t: &str, basis| {
        let mut w = zin(&format!("g{i}"), t, &["ene"], basis);
        w.velden.insert("orde".into(), i.to_string());
        w
    };
    let id = stel_voor(
        &o,
        &o.dienst,
        (0..45).map(|i| vol(i, W5, None)).collect(),
        "steunt",
    )
    .await
    .unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    let st = o.lees(&bea.token).await.unwrap();
    assert_eq!(st.zinnen("vliegen").len(), 45);
    // Alle zinnen vervangen: per zin twee statuswijzigingen.
    let ws = (0..45)
        .map(|i| {
            vol(
                i,
                "Het verbruik daalt met 30 procent.",
                Some(
                    st.geldend(Soort::Zin, &format!("g{i}"))
                        .unwrap()
                        .hash
                        .clone(),
                ),
            )
        })
        .collect();
    let id = stel_voor(&o, &o.dienst, ws, "steunt").await.unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    let st = o.lees(&bea.token).await.unwrap();
    assert!(
        st.zinnen("vliegen").len() == 45
            && st
                .zinnen("vliegen")
                .iter()
                .all(|z| z.versie.veld("tekst").starts_with("Het verbruik"))
    );
}

fn regel(tekst: &str, vorm: &str, claims: &[&str]) -> Regel {
    Regel {
        tekst: tekst.into(),
        vorm: vorm.into(),
        eigen: claims.is_empty(),
        claims: claims.iter().map(|c| c.to_string()).collect(),
        ..Default::default()
    }
}
fn blad(secties: Vec<(&str, u8, Vec<Regel>)>) -> Blad {
    serde_json::from_value::<Blad>(serde_json::json!({"titel": "Netto nul", "beschrijving": "Over minder uitstoot.", "categorieen": ["Klimaat"], "andere_namen": ["Net zero"], "reden": "Proef"}))
        .map(|b| Blad {
            secties: secties
                .into_iter()
                .map(|(kop, niveau, regels)| Deel {
                    orde: None,
                    kop: kop.into(),
                    niveau,
                    regels,
                })
                .collect(),
            ..b
        })
        .unwrap()
}
/// De weg van de bewerker: verschil, controles, vastleggen.
async fn dien_in(o: &Opslag, wie: &Wie, b: &Blad) -> String {
    let mut st = o.lees(&wie.token).await.unwrap();
    let u = verschil(&mut st, &o.p, &Bronkast::default(), b).unwrap();
    assert!(u.goed(), "{} {:?}", u.kop, u.regels);
    let r = u.verzoek.unwrap();
    let v = o.versies(&st, &r).unwrap();
    o.stel_voor(wie, &st, &r, &v, &vec![oordeel("steunt"); v.len()], KEURDER)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn een_heel_artikel_met_opmaak_en_geschiedenis() {
    let (o, lot, rob, bea) = (
        opslag().await,
        persoon("lot").await,
        persoon("rob").await,
        persoon("bea").await,
    );
    let b = blad(vec![
        ("", 2, vec![regel("Een inleiding.", "", &["ene"])]),
        (
            "Cijfers",
            2,
            vec![
                regel("Dit zijn de cijfers:", "", &[]),
                regel("Jaar 2050 | Daling", "tabelkop", &[]),
                regel("Uitstoot | 90%", "tabelrij", &["net"]),
                regel("30 procent minder", "punt", &["ene"]),
            ],
        ),
        ("Later", 3, vec![regel("Dat is nog ver weg.", "", &["net"])]),
    ]);
    let id = dien_in(&o, &rob, &b).await;
    // De eigen tekst van de redactie vraagt altijd een lezer, ook al zegt de keurder overal ja.
    nee(
        keur(&o, &bea, &id, false).await,
        422,
        "eigen tekst hebt gelezen",
    );
    let st = o.lees(&bea.token).await.unwrap();
    let eigen = st
        .versies
        .iter()
        .find(|(_, g)| g.versie.eigen())
        .unwrap()
        .1
        .versie
        .clone();
    let (iri, plek) = (eigen.iri(&o.p), eigen.plek_iri(&o.p));
    let mut wijzer = vec![];
    // Buiten de toepassing om, zonder te melden dat iemand het las: dan weigert de database.
    let mut goed = forceer_in(&o, &bea, &iri, &plek, "rob", "netto-nul", wijzer.clone()).await;
    nee(goed, 422, "Eigen tekst zonder citaat");
    wijzer.push(Feit {
        graaf: o.p.graaf(Some("netto-nul")),
        s: iri.clone(),
        p: format!("{IDOC}readBy"),
        o: Obj::Iri(bea.iri(&o.p.tenant)),
    });
    goed = forceer_in(&o, &bea, &iri, &plek, "rob", "netto-nul", wijzer).await;
    goed.unwrap();
    keur(&o, &bea, &id, true).await.unwrap();

    let st = o.lees(&lot.token).await.unwrap();
    let p = st
        .paginas(&o)
        .into_iter()
        .find(|p| p.id == "netto-nul")
        .unwrap();
    let vormen: Vec<&str> = p.zinnen().map(|z| z.vorm.as_str()).collect();
    assert_eq!(vormen, ["", "", "tabelkop", "tabelrij", "punt", ""]);
    assert_eq!(
        (p.secties[2].kop.as_str(), p.secties[2].niveau),
        ("Later", 3)
    );
    // De categorie staat als knoop in de graaf.
    let q = format!("SELECT ?t WHERE {{ GRAPH <{}> {{ ?v <http://purl.org/dc/terms/subject> ?c . ?c a <{IDOC}KnowledgeCategory> ; <http://purl.org/dc/terms/title> ?t }} }}", o.p.graaf(Some("netto-nul")));
    assert_eq!(o.b.ig.select(&lot.token, &q).await.unwrap().len(), 1);
    let l = st.geschiedenis(&o, "netto-nul");
    assert!(!l.is_empty() && l[0]["door"] == "Bea" && l[0]["van"] == "Rob");
    let toen = st.van_toen(&o, "netto-nul", l.len()).unwrap();
    assert_eq!(toen["pagina"]["secties"].as_array().unwrap().len(), 3);
}

#[tokio::test]
#[ignore = "vraagt lokaal/stapel.sh"]
async fn wie_voorstelde_trekt_in_en_kan_het_opnieuw_proberen() {
    let (o, rob, bea, bram) = (
        opslag().await,
        persoon("rob").await,
        persoon("bea").await,
        persoon("bram").await,
    );
    let w = || vec![zin("w5", W5, &["ene"], None)];
    let id = stel_voor(&o, &rob, w(), "steunt").await.unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    assert!(st.voorbeeld(&o, &id).is_some());
    nee(o.trek_in(&bram, &st, &id, "").await, 403, "");
    o.trek_in(&rob, &st, &id, "").await.unwrap();
    let st = o.lees(&bea.token).await.unwrap();
    assert!(st.voorbeeld(&o, &id).is_none());
    nee(
        o.keur_goed(&bea, &st, &id, None, true).await,
        409,
        "al besloten",
    );
    // Hetzelfde nog een keer voorstellen kan gewoon.
    let id = stel_voor(&o, &rob, w(), "steunt").await.unwrap();
    keur(&o, &bea, &id, false).await.unwrap();
    let st = o.lees(&bea.token).await.unwrap();
    assert_eq!(st.zinnen("vliegen").len(), 1);
    // Wat de machine voorlegde, mag een redacteur vervangen.
    let id = stel_voor(
        &o,
        &o.dienst,
        vec![zin(
            "w6",
            "De uitstoot daalt met 90 procent.",
            &["net"],
            None,
        )],
        "steunt",
    )
    .await
    .unwrap();
    let st = o.lees(&rob.token).await.unwrap();
    o.trek_in(&rob, &st, &id, "Vervangen").await.unwrap();
}
