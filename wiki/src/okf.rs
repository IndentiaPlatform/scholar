//! De kennisbank als Open Knowledge Format v0.3: Markdown met bronnen, citaten en controles in de kop.

use crate::blik::{Pagina, Zin};
use crate::invoer::EIGEN;
use crate::model::Soort;
use crate::opslag::{Claim, Opslag, Stand};
use crate::rdf::IDOC;
use crate::tekst::{okf_schakels, sha256};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;

const PRODUCENT: &str = concat!("scholar-wiki/", env!("CARGO_PKG_VERSION"));

/// Een JSON-string is geldige YAML 1.2.
fn y(s: &str) -> String {
    Value::from(s).to_string()
}

fn bron_tekst(st: &Stand, c: &Claim) -> String {
    let w = st.werken.get(&c.werk).cloned().unwrap_or_default();
    format!(
        "{} {}, {}{}",
        w.instituut,
        w.jaar,
        w.titel,
        if c.pagina > 0 {
            format!(", p. {}", c.pagina)
        } else {
            ", samenvatting".into()
        }
    )
}

fn bron_adres(st: &Stand, c: &Claim) -> String {
    let w = st.werken.get(&c.werk).cloned().unwrap_or_default();
    match &w.pdf {
        Some(p) if c.pagina > 0 => format!("{p}#page={}", c.pagina),
        _ => w.url,
    }
}

/// De zinnen van een sectie in Markdown: alinea's, lijsten en tabellen, met de voetnoten aan het eind van elke zin.
fn regels(zinnen: &[Zin]) -> Vec<String> {
    let mut uit: Vec<String> = Vec::new();
    let (mut vorig, mut nummer) = ("", 0);
    for (i, z) in zinnen.iter().enumerate() {
        let noten: String = z
            .claims
            .iter()
            .map(|c| format!("[^{c}]"))
            .collect::<String>()
            + if z.eigen { "[^eigen]" } else { "" };
        let tekst = okf_schakels(&z.tekst);
        // Achter een tabel kan niets doorlopen.
        let vorm = match z.vorm.as_str() {
            "" if vorig.starts_with("tabel") => "alinea",
            v => v,
        };
        let blok = !vorm.is_empty();
        let sluit_aan =
            vorm == vorig && vorm != "alinea" || vorm == "tabelrij" && vorig == "tabelkop";
        if i > 0 && blok && !sluit_aan {
            uit.push(String::new());
        }
        nummer = if vorm == "nummer" {
            nummer + 1
        } else if blok {
            0
        } else {
            nummer
        };
        match vorm {
            "punt" => uit.push(format!("- {tekst}{noten}")),
            "nummer" => uit.push(format!("{nummer}. {tekst}{noten}")),
            "tabelkop" | "tabelrij" => {
                let cellen: Vec<&str> = tekst.split('|').map(str::trim).collect();
                let streep = format!("|{}", " --- |".repeat(cellen.len()));
                if vorm == "tabelrij" && !vorig.starts_with("tabel") {
                    uit.extend([format!("|{}", "  |".repeat(cellen.len())), streep.clone()]);
                }
                uit.push(format!("| {}{noten} |", cellen.join(" | ")));
                if vorm == "tabelkop" {
                    uit.push(streep);
                }
            }
            "" if matches!(vorig, "punt" | "nummer") => uit.push(format!("   {tekst}{noten}")),
            _ => uit.push(format!("{tekst}{noten}")),
        }
        if blok {
            vorig = vorm;
        }
    }
    uit
}

/// De waarden van `check` in de bundel. Alleen `deels` houdt het vinkje `verified` van de pagina tegen.
fn pagina(st: &Stand, o: &Opslag, p: &Pagina) -> String {
    let mut gebruikt: Vec<&Claim> = Vec::new();
    for c in p
        .zinnen()
        .flat_map(|z| &z.claims)
        .filter_map(|c| st.claims.get(c))
    {
        if !gebruikt.iter().any(|g| g.id == c.id) {
            gebruikt.push(c);
        }
    }
    let mut body = vec![
        format!("# {}", p.titel),
        String::new(),
        p.beschrijving.clone(),
        String::new(),
    ];
    for s in &p.secties {
        if !s.kop.is_empty() {
            let hekjes = if s.niveau > 2 { "###" } else { "##" };
            body.extend([format!("{hekjes} {}", s.kop), String::new()]);
        }
        body.extend(regels(&s.zinnen));
        body.push(String::new());
    }
    if p.zinnen().any(|z| z.eigen) {
        body.push(format!(
            "[^{EIGEN}]: Eigen tekst van de redactie, zonder bron."
        ));
    }
    body.extend(
        gebruikt
            .iter()
            .map(|c| format!("[^{}]: {}: \"{}\"", c.id, bron_tekst(st, c), c.citaat)),
    );
    let tekst = body.join("\n") + "\n";
    let laatste: Option<&Zin> = p.zinnen().max_by_key(|z| &z.op);
    let machine = laatste.is_none_or(|z| z.van == o.dienst.naam);
    let maker = if machine {
        PRODUCENT.to_string()
    } else {
        format!(
            "human:{}",
            laatste.map(|z| z.van.to_lowercase()).unwrap_or_default()
        )
    };
    let mut k = vec![
        "---".into(),
        format!("type: {}", y(&p.soort)),
        format!("title: {}", y(&p.titel)),
        format!("description: {}", y(&p.beschrijving)),
        "status: stable".into(),
    ];
    for (naam, l) in [("tags", &p.categorieen), ("aliases", &p.andere_namen)] {
        if !l.is_empty() {
            k.push(format!(
                "{naam}: [{}]",
                l.iter().map(|x| y(x)).collect::<Vec<_>>().join(", ")
            ));
        }
    }
    k.push(format!(
        "generated: {{ by: {}, at: {} }}",
        y(&maker),
        y(&p.op)
    ));
    if p.zinnen().next().is_some() && p.zinnen().all(|z| z.stand != "deels") {
        k.push("verified:".into());
        let keurders: BTreeMap<String, String> = p
            .zinnen()
            .map(|z| (z.door.to_lowercase(), z.op.clone()))
            .collect();
        k.extend(keurders.iter().map(|(wie, op)| {
            format!(
                "  - {{ by: {}, at: {}, x-indentia-body-sha256: {} }}",
                y(&format!("human:{wie}")),
                y(op),
                y(&sha256(&tekst))
            )
        }));
    }
    if !gebruikt.is_empty() {
        k.push("sources:".into());
    }
    for c in &gebruikt {
        let instituut = st
            .werken
            .get(&c.werk)
            .map(|w| w.instituut.to_lowercase())
            .unwrap_or_default();
        k.extend([
            format!("  - id: {}", c.id),
            format!("    resource: {}", y(&bron_adres(st, c))),
            format!("    title: {}", y(&bron_tekst(st, c))),
            format!("    author: {}", y(&format!("team:{instituut}"))),
            format!(
                "    x-indentia-publication: {}",
                y(&format!("/references/{}.md", c.werk))
            ),
            format!("    x-indentia-claim: {}", y(&c.iri)),
            format!("    x-indentia-quote: {}", y(&c.citaat)),
            format!("    x-indentia-page: {}", c.pagina),
            format!("    x-indentia-group: {}", y(&c.groep)),
        ]);
    }
    k.extend([
        format!("x-indentia-iri: {}", y(&o.p.plek(Soort::Kop, &p.id))),
        format!("x-indentia-head-sha256: {}", y(&p.hash)),
        "x-indentia-sentences:".into(),
    ]);
    for z in p.zinnen() {
        let mut r = format!(
            "  - {{ id: {}, sha256: {}, sources: [{}], check: {}",
            y(&z.id),
            y(&z.hash),
            z.claims.join(", "),
            y(&z.stand)
        );
        if !z.reeks.is_empty() {
            r += &format!(", computed: {}, series: {}", y(&z.telling), y(&z.reeks));
        }
        if z.stand == "deels" && !z.toelichting.is_empty() {
            r += &format!(", note: {}", y(&z.toelichting));
        }
        k.push(r + " }");
    }
    let rel: Vec<_> = st
        .alles(Soort::Verband)
        .into_iter()
        .filter(|r| r.versie.veld("van") == p.id)
        .collect();
    if !rel.is_empty() {
        k.push("x-indentia-relations:".into());
        k.extend(rel.iter().map(|r| {
            format!(
                "  - {{ type: {}, target: {}, sources: [{}] }}",
                y(r.versie.veld("verband")),
                y(&format!("/{}.md", r.versie.veld("naar"))),
                r.versie.claims().join(", ")
            )
        }));
    }
    let teg: Vec<_> = st
        .alles(Soort::Tegenspraak)
        .into_iter()
        .filter(|t| {
            t.versie
                .steun
                .iter()
                .any(|s| gebruikt.iter().any(|c| c.id == s.claim))
        })
        .collect();
    if !teg.is_empty() {
        k.push("x-indentia-conflicts:".into());
        for t in teg {
            let kant = |k: &str| {
                t.versie
                    .steun
                    .iter()
                    .filter(|s| s.kant == k)
                    .filter_map(|s| st.claims.get(&s.claim))
                    .map(|c| y(&c.iri))
                    .collect::<Vec<_>>()
                    .join(", ")
            };
            k.push(format!(
                "  - {{ question: {}, state: {}, for: [{}], against: [{}] }}",
                y(t.versie.veld("vraag")),
                y(t.versie.veld("stand")),
                kant("voor"),
                kant("tegen")
            ));
        }
    }
    format!("{}\n---\n\n{tekst}", k.join("\n"))
}

/// De hele bundel: pad naar inhoud.
pub fn bundel(st: &Stand, o: &Opslag) -> BTreeMap<String, String> {
    let mut uit = BTreeMap::new();
    let ps = st.paginas(o);
    for p in &ps {
        uit.insert(format!("{}.md", p.id), pagina(st, o, p));
    }
    // Alleen publicaties waar de gepubliceerde tekst op steunt.
    let nodig: BTreeSet<&String> = [Soort::Zin, Soort::Verband, Soort::Tegenspraak]
        .into_iter()
        .flat_map(|s| st.alles(s))
        .flat_map(|v| &v.versie.steun)
        .filter_map(|s| st.claims.get(&s.claim))
        .map(|c| &c.werk)
        .collect();
    let werken: Vec<_> = st
        .werken
        .values()
        .filter(|w| nodig.contains(&w.id))
        .collect();
    for w in &werken {
        let mut r = vec![
            "---".to_string(),
            "type: \"Publicatie\"".into(),
            format!("title: {}", y(&w.titel)),
            format!(
                "description: {}",
                y(&format!(
                    "{}, {}{}",
                    w.instituut,
                    w.jaar,
                    w.nummer
                        .as_ref()
                        .map(|n| format!(", {n}"))
                        .unwrap_or_default()
                ))
            ),
            format!("resource: {}", y(w.pdf.as_ref().unwrap_or(&w.url))),
            format!("x-indentia-iri: {}", y(&w.iri)),
            format!("x-indentia-landing-page: {}", y(&w.url)),
        ];
        r.extend(
            w.sha256
                .iter()
                .map(|h| format!("x-indentia-sha256: {}", y(h))),
        );
        r.extend([
            "---".into(),
            String::new(),
            format!("# {}", w.titel),
            String::new(),
            format!("{}, {}.", w.instituut, w.jaar),
            String::new(),
        ]);
        uit.insert(format!("references/{}.md", w.id), r.join("\n"));
    }
    let mut i = vec![
        "---".to_string(),
        "okf_version: \"0.3\"".into(),
        format!("title: {}", y(&st.titel)),
        format!("description: {}", y(&st.beschrijving)),
        format!("x-indentia-iri: {}", y(&o.p.kennisbank())),
        "---".into(),
        String::new(),
        format!("# {}", st.titel),
        String::new(),
        "## Artikelen".into(),
        String::new(),
    ];
    i.extend(
        ps.iter()
            .map(|p| format!("- [{}]({}.md) - {}", p.titel, p.id, p.beschrijving)),
    );
    i.extend([
        String::new(),
        "## Publicaties".into(),
        String::new(),
        format!(
            "- [Publicaties](references/index.md) - De {} publicaties waaruit deze wiki citeert.",
            werken.len()
        ),
        String::new(),
    ]);
    uit.insert("index.md".into(), i.join("\n"));
    let mut i = vec!["# Publicaties".to_string(), String::new()];
    i.extend(
        werken
            .iter()
            .map(|w| format!("- [{}]({}.md) - {}, {}", w.titel, w.id, w.instituut, w.jaar)),
    );
    uit.insert("references/index.md".into(), i.join("\n") + "\n");
    let mut dagen: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for l in st.logboek(o) {
        let s = |k: &str| l[k].as_str().unwrap_or_default().to_string();
        let n = l["aantal"].as_u64().unwrap_or(1);
        dagen
            .entry(s("op").chars().take(10).collect())
            .or_default()
            .push(format!(
                "{} {} in {} door {}. Reden: {}",
                if n == 1 {
                    "Eén voorstel".into()
                } else {
                    format!("{n} voorstellen")
                },
                if s("besluit") == "goed" {
                    "goedgekeurd"
                } else {
                    "afgewezen"
                },
                s("waar"),
                s("door"),
                s("reden")
            ));
    }
    let mut l = vec!["# Logboek".to_string(), String::new()];
    for (dag, r) in dagen.into_iter().rev() {
        l.extend([format!("## {dag}"), String::new()]);
        l.extend(r.into_iter().map(|t| format!("- {t}")));
        l.push(String::new());
    }
    uit.insert("log.md".into(), l.join("\n"));
    debug_assert!(
        uit.values()
            .all(|t| !t.contains(&format!("{IDOC}knowledge-proposal"))),
        "voorstellen horen niet in de bundel"
    );
    uit
}

pub fn zip(b: &BTreeMap<String, String>) -> std::io::Result<Vec<u8>> {
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opties = zip::write::SimpleFileOptions::default();
    for (naam, t) in b {
        z.start_file(naam, opties)?;
        z.write_all(t.as_bytes())?;
    }
    Ok(z.finish()?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zin(vorm: &str, tekst: &str, claims: &[&str]) -> Zin {
        Zin {
            id: "z1".into(),
            hash: String::new(),
            tekst: tekst.into(),
            ruw: tekst.into(),
            claims: claims.iter().map(|c| c.to_string()).collect(),
            stand: String::new(),
            toelichting: String::new(),
            door: String::new(),
            van: String::new(),
            op: String::new(),
            reeks: String::new(),
            telling: String::new(),
            orde: String::new(),
            vorm: vorm.into(),
            eigen: claims.is_empty(),
            voorstel: None,
        }
    }

    #[test]
    fn opmaak_naar_markdown() {
        let l = regels(&[
            zin("", "Eerste.", &["a"]),
            zin("", "Tweede over [netto nul](netto-nul).", &["b"]),
            zin("alinea", "Daarna:", &[]),
            zin("punt", "een", &["a"]),
            zin("punt", "twee", &["a", "b"]),
            zin("", "en meer", &["b"]),
            zin("nummer", "stap", &["a"]),
            zin("nummer", "stap", &["a"]),
            zin("tabelkop", "Jaar | Uitstoot", &[]),
            zin("tabelrij", "2030 | laag", &["a"]),
            zin("", "Na de tabel.", &["a"]),
            zin("tabelrij", "a | b", &["a"]),
        ]);
        assert_eq!(
            l.join("\n"),
            "Eerste.[^a]\nTweede over [netto nul](/netto-nul.md).[^b]\n\nDaarna:[^eigen]\n\n- een[^a]\n- twee[^a][^b]\n   en meer[^b]\n\n1. stap[^a]\n2. stap[^a]\n\n\
             | Jaar | Uitstoot[^eigen] |\n| --- | --- |\n| 2030 | laag[^a] |\n\nNa de tabel.[^a]\n\n|  |  |\n| --- | --- |\n| a | b[^a] |"
        );
    }
}
