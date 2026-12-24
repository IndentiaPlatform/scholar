//! Controles op tekst waar geen taalmodel aan te pas komt.

use sha2::{Digest, Sha256};

pub fn sha256(s: &str) -> String {
    Sha256::digest(s.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Witruimte tot één spatie: pdf-tekst breekt zinnen af op willekeurige plekken.
pub fn norm(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Vindt `[tekst](artikel-id)`: begin en eind van het geheel, de tekst en het doel.
fn schakels(t: &str) -> Vec<(usize, usize, &str, &str)> {
    let mut uit = Vec::new();
    let mut van = 0;
    while let Some(a) = t[van..].find('[').map(|i| i + van) {
        van = a + 1;
        let Some(m) = t[a..].find("](").map(|i| i + a) else {
            break;
        };
        let Some(e) = t[m..].find(')').map(|i| i + m) else {
            break;
        };
        let (tekst, doel) = (&t[a + 1..m], &t[m + 2..e]);
        let goed = !tekst.is_empty()
            && !tekst.contains(['[', ']'])
            && !doel.is_empty()
            && doel
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if goed {
            uit.push((a, e + 1, tekst, doel));
            van = e + 1;
        }
    }
    uit
}

fn vervang(t: &str, f: impl Fn(&str, &str) -> String) -> String {
    let (mut uit, mut van) = (String::with_capacity(t.len()), 0);
    for (a, e, tekst, doel) in schakels(t) {
        uit.push_str(&t[van..a]);
        uit.push_str(&f(tekst, doel));
        van = e;
    }
    uit.push_str(&t[van..]);
    uit
}

/// De zin zonder verwijzingen en zonder nadruk: wat een lezer leest.
pub fn kaal(t: &str) -> String {
    zonder_nadruk(&vervang(t, |tekst, _| tekst.to_string()))
}

/// Haalt `**vet**` en `_cursief_` weg. Een sterretje of streepje dat geen nadruk is, blijft staan. `ontleed` in
/// shared/wiki.ts volgt dezelfde regels.
fn zonder_nadruk(t: &str) -> String {
    let k: Vec<char> = t.chars().collect();
    let woord = |i: Option<&char>| i.is_some_and(|c| c.is_alphanumeric());
    let dicht = |i: usize| !k[i].is_whitespace();
    let (mut uit, mut i) = (String::with_capacity(t.len()), 0);
    while i < k.len() {
        if k[i..].starts_with(&['*', '*']) && k.get(i + 2).is_some_and(|c| !c.is_whitespace()) {
            let eind = (i + 3..k.len().saturating_sub(1))
                .find(|j| k[*j..].starts_with(&['*', '*']) && dicht(j - 1));
            if let Some(j) = eind {
                uit.push_str(&zonder_nadruk(&k[i + 2..j].iter().collect::<String>()));
                i = j + 2;
                continue;
            }
        }
        let begin = k[i] == '_'
            && (i == 0 || !woord(k.get(i - 1)))
            && k.get(i + 1)
                .is_some_and(|c| !c.is_whitespace() && *c != '_');
        if begin {
            let eind =
                (i + 2..k.len()).find(|j| k[*j] == '_' && dicht(j - 1) && !woord(k.get(j + 1)));
            if let Some(j) = eind {
                uit.push_str(&zonder_nadruk(&k[i + 1..j].iter().collect::<String>()));
                i = j + 1;
                continue;
            }
        }
        uit.push(k[i]);
        i += 1;
    }
    uit
}

/// Verwijzingen als Markdown-paden in een OKF-bundel.
pub fn okf_schakels(t: &str) -> String {
    vervang(t, |tekst, doel| format!("[{tekst}](/{doel}.md)"))
}

/// Maakt gewone tekst van de verwijzingen waarvoor `weg` waar is.
pub fn zonder_schakels(t: &str, weg: impl Fn(&str) -> bool) -> String {
    vervang(t, |tekst, doel| {
        if weg(doel) {
            tekst.to_string()
        } else {
            format!("[{tekst}]({doel})")
        }
    })
}

/// De artikelen waar een zin naar verwijst.
pub fn doelen(t: &str) -> Vec<String> {
    schakels(t).into_iter().map(|s| s.3.to_string()).collect()
}

/// Getallen in één schrijfwijze: 2.000, 2,000 en 2000 zijn gelijk, en 1,6 is 1.6. De 2 in CO2 is geen getal.
pub fn getallen(t: &str) -> Vec<String> {
    let k: Vec<char> = kaal(t).chars().collect();
    let (mut uit, mut i) = (Vec::new(), 0);
    while i < k.len() {
        if !k[i].is_ascii_digit()
            || (i > 0 && (k[i - 1].is_alphabetic() || k[i - 1].is_ascii_digit()))
        {
            i += 1;
            continue;
        }
        let begin = i;
        while i < k.len()
            && (k[i].is_ascii_digit()
                || (matches!(k[i], '.' | ',') && k.get(i + 1).is_some_and(char::is_ascii_digit)))
        {
            i += 1;
        }
        uit.push(eenvorm(&k[begin..i].iter().collect::<String>()));
    }
    uit
}

fn eenvorm(g: &str) -> String {
    let delen: Vec<&str> = g.split(['.', ',']).collect();
    if delen.len() > 1
        && (1..=3).contains(&delen[0].len())
        && delen[1..].iter().all(|d| d.len() == 3)
    {
        return delen.concat();
    }
    let p = g.replacen(',', ".", 1);
    match p.rsplit_once('.') {
        Some((heel, nul)) if nul.bytes().all(|b| b == b'0') => heel.to_string(),
        _ => p,
    }
}

/// Staat het citaat woord voor woord op deze bladzijde? Geeft ook de tekst ervoor en erna, voor de lezer.
pub fn letterlijk(citaat: &str, bladzijde: &str) -> Option<(String, String)> {
    let (c, b) = (norm(citaat), norm(bladzijde));
    if c.chars().count() < 12 {
        return None;
    }
    let i = b.find(&c)?;
    let ervoor: Vec<char> = b[..i].chars().collect();
    let voor: String = ervoor[ervoor.len().saturating_sub(170)..].iter().collect();
    let na: String = b[i + c.len()..].chars().take(170).collect();
    Some((voor, na))
}

/// Wat van een bron meetelt als bewijs voor een getal: het citaat zelf, het jaar en de titel van de publicatie.
pub struct Bewijs<'a> {
    pub citaat: &'a str,
    pub jaar: i64,
    pub titel: &'a str,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Controle {
    pub ok: bool,
    pub bron: bool,
    pub cijfers: Vec<String>,
    pub reden: String,
}

/// De harde controles. `ok: false` houdt een voorstel tegen, wie het ook doet.
pub fn controleer(tekst: &str, bewijs: &[Bewijs]) -> Controle {
    let fout = |bron, cijfers, reden: &str| Controle {
        ok: false,
        bron,
        cijfers,
        reden: reden.to_string(),
    };
    if kaal(tekst).trim().is_empty() {
        return fout(!bewijs.is_empty(), vec![], "De zin is leeg.");
    }
    if bewijs.is_empty() {
        return fout(false, vec![], "Er hoort geen citaat bij deze zin.");
    }
    let mag: Vec<String> = bewijs
        .iter()
        .flat_map(|b| {
            [
                getallen(b.citaat),
                vec![b.jaar.to_string()],
                getallen(b.titel),
            ]
            .concat()
        })
        .collect();
    let mut cijfers: Vec<String> = Vec::new();
    for g in getallen(tekst) {
        if !mag.contains(&g) && !cijfers.contains(&g) {
            cijfers.push(g);
        }
    }
    let reden = if cijfers.is_empty() {
        String::new()
    } else {
        format!("{} staat niet in het citaat.", cijfers.join(" en "))
    };
    Controle {
        ok: cijfers.is_empty(),
        bron: true,
        cijfers,
        reden,
    }
}

/// Eigen tekst heeft geen bron, en mag daarom geen getal noemen. De kop van een tabel wel: `2030` boven een kolom beweert niets.
pub fn controleer_eigen(tekst: &str, vorm: &str) -> Controle {
    let mut cijfers: Vec<String> = Vec::new();
    if vorm != "tabelkop" {
        for g in getallen(tekst) {
            if !cijfers.contains(&g) {
                cijfers.push(g);
            }
        }
    }
    let leeg = kaal(tekst).trim().is_empty();
    Controle {
        ok: !leeg && cijfers.is_empty(),
        bron: true,
        reden: if leeg {
            "De zin is leeg.".into()
        } else if cijfers.is_empty() {
            String::new()
        } else {
            format!(
                "{} vraagt een bron. Eigen tekst noemt geen getallen.",
                cijfers.join(" en ")
            )
        },
        cijfers,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn getallen_in_een_schrijfwijze() {
        assert_eq!(getallen("2.000 en 2,000 en 2000"), ["2000", "2000", "2000"]);
        assert_eq!(
            getallen("1,6 en 1.6 en 1.60 en 3.0"),
            ["1.6", "1.6", "1.60", "3"]
        );
        assert_eq!(getallen("CO2 daalt 90 procent (in 2050)."), ["90", "2050"]);
        assert_eq!(
            getallen("tot 1.350 euro, zie [Destination 2050](destination-2050)"),
            ["1350", "2050"]
        );
        assert!(getallen("geen cijfer, wel H2 en CO2").is_empty());
    }

    #[test]
    fn schakels_blijven_tekst() {
        assert_eq!(
            kaal("met [duurzame kerosine](duurzame-kerosine) erbij"),
            "met duurzame kerosine erbij"
        );
        assert_eq!(okf_schakels("[a](b-c)"), "[a](/b-c.md)");
        assert_eq!(kaal("[x](javascript:alert)"), "[x](javascript:alert)");
        assert_eq!(kaal("los [haakje en é"), "los [haakje en é");
        assert_eq!(doelen("[a](b) en [c](d-1)"), ["b", "d-1"]);
    }

    /// Dezelfde gevallen als in tests/wiki-tekst.test.ts.
    #[test]
    fn nadruk_telt_niet_mee_als_tekst() {
        for (met, zonder) in [
            ("Een **vet** woord", "Een vet woord"),
            ("Een _schuin_ woord.", "Een schuin woord."),
            ("**Vet met _schuin_ erin**", "Vet met schuin erin"),
            ("**[Netto nul](netto-nul)** in 2050", "Netto nul in 2050"),
            ("2 ** 3 en ** 4", "2 ** 3 en ** 4"),
            ("snake_case_naam", "snake_case_naam"),
            ("een _ los streepje_ hier", "een _ los streepje_ hier"),
            ("**open", "**open"),
            ("****", "****"),
        ] {
            assert_eq!(kaal(met), zonder);
        }
        assert_eq!(getallen("**30** procent"), ["30"]);
    }

    #[test]
    fn een_citaat_is_letterlijk_of_het_telt_niet() {
        let p = "Eerst dit.\nA hydrogen-powered aircraft\nin 2035. Daarna dat.";
        let (voor, na) = letterlijk("A hydrogen-powered aircraft in 2035.", p).unwrap();
        assert_eq!(
            (voor.as_str(), na.as_str()),
            ("Eerst dit. ", " Daarna dat.")
        );
        assert!(letterlijk("A hydrogen powered aircraft in 2035.", p).is_none());
        assert!(
            letterlijk("in 2035.", p).is_none(),
            "te kort om iets te bewijzen"
        );
    }

    #[test]
    fn harde_controles() {
        let b = [Bewijs {
            citaat: "by 90% net",
            jaar: 2025,
            titel: "Destination 2050",
        }];
        assert!(
            controleer(
                "In 2050 daalt dit met 90 procent, zegt de uitgave van 2025.",
                &b
            )
            .ok
        );
        let c = controleer("Dit daalt met 95 procent en nog eens 95.", &b);
        assert_eq!((c.ok, c.cijfers), (false, vec!["95".to_string()]));
        assert!(!controleer("Zonder bron.", &[]).bron);
        assert!(!controleer("  ", &b).ok);
    }

    #[test]
    fn eigen_tekst_noemt_geen_getal() {
        assert!(controleer_eigen("Dit artikel gaat over H2 en [netto nul](netto-nul).", "").ok);
        let c = controleer_eigen("Het daalt met 30 procent.", "alinea");
        assert_eq!((c.ok, c.cijfers), (false, vec!["30".to_string()]));
        assert!(controleer_eigen("Toestel | 2035 | 2040", "tabelkop").ok);
        assert!(!controleer_eigen(" ", "").ok);
    }
}
