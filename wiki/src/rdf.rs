//! Feiten voor een GovernedCommit en hun canonieke hash. Overgenomen uit effectgraaf
//! (`crates/effect-api/src/governed.rs`, eigen code van Indentia) en ingekort tot wat hier nodig is.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub const ID: &str = "https://id.indentia.ai/";
pub const IDOC: &str = "https://id.indentia.ai/document/";
pub const IGOV: &str = "https://id.indentia.ai/governance/";
pub const PROV: &str = "http://www.w3.org/ns/prov#";
pub const DCT: &str = "http://purl.org/dc/terms/";
pub const CITO: &str = "http://purl.org/spar/cito/";
pub const RDF: &str = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
pub const XSD: &str = "http://www.w3.org/2001/XMLSchema#";

#[derive(Clone, Debug, PartialEq)]
pub enum Obj {
    Iri(String),
    Lit(String),
    /// Waarde en XSD-type (`integer`, `boolean`, `dateTime`).
    Xsd(String, &'static str),
    /// RDF 1.2: `<<( s p o )>>`, een triple die wordt genoemd en niet beweerd.
    Triple(String, String, String),
}

impl Obj {
    pub fn json(&self) -> Value {
        match self {
            Obj::Iri(i) => json!({"kind": "iri", "value": i}),
            Obj::Lit(v) => json!({"kind": "literal", "value": v}),
            Obj::Xsd(v, t) => {
                json!({"kind": "literal", "value": v, "datatype": format!("{XSD}{t}")})
            }
            Obj::Triple(s, p, o) => {
                json!({"kind": "triple_term", "subject": s, "predicate": p, "object": {"kind": "iri", "value": o}})
            }
        }
    }

    pub fn nt(&self) -> String {
        match self {
            Obj::Iri(i) => format!("<{i}>"),
            Obj::Lit(v) => aanhaal(v),
            Obj::Xsd(v, t) => format!("{}^^<{XSD}{t}>", aanhaal(v)),
            Obj::Triple(s, p, o) => format!("<<( <{s}> <{p}> <{o}> )>>"),
        }
    }
}

pub fn aanhaal(s: &str) -> String {
    let mut uit = String::with_capacity(s.len() + 2);
    uit.push('"');
    for c in s.chars() {
        match c {
            '\u{08}' => uit.push_str("\\b"),
            '\t' => uit.push_str("\\t"),
            '\n' => uit.push_str("\\n"),
            '\u{0C}' => uit.push_str("\\f"),
            '\r' => uit.push_str("\\r"),
            '"' => uit.push_str("\\\""),
            '\\' => uit.push_str("\\\\"),
            '\0'..='\u{1F}' | '\u{7F}' => uit.push_str(&format!("\\u{:04X}", c as u32)),
            _ => uit.push(c),
        }
    }
    uit.push('"');
    uit
}

#[derive(Clone, Debug, PartialEq)]
pub struct Feit {
    pub graaf: String,
    pub s: String,
    pub p: String,
    pub o: Obj,
}

impl Feit {
    pub fn json(&self) -> Value {
        json!({"subject": self.s, "predicate": self.p, "object": self.o.json(), "graph": self.graaf})
    }
}

/// Verzamelt feiten in één graaf.
pub struct Feiten {
    pub graaf: String,
    pub lijst: Vec<Feit>,
}

impl Feiten {
    pub fn in_graaf(graaf: impl Into<String>) -> Self {
        Feiten {
            graaf: graaf.into(),
            lijst: Vec::new(),
        }
    }
    pub fn zet(&mut self, s: &str, p: String, o: Obj) -> &mut Self {
        self.lijst.push(Feit {
            graaf: self.graaf.clone(),
            s: s.to_string(),
            p,
            o,
        });
        self
    }
    pub fn iri(&mut self, s: &str, p: String, o: &str) -> &mut Self {
        self.zet(s, p, Obj::Iri(o.to_string()))
    }
    pub fn lit(&mut self, s: &str, p: String, o: &str) -> &mut Self {
        self.zet(s, p, Obj::Lit(o.to_string()))
    }
    pub fn getal(&mut self, s: &str, p: String, o: i64) -> &mut Self {
        self.zet(s, p, Obj::Xsd(o.to_string(), "integer"))
    }
}

/// Wat een commit verandert en waar hij van uitgaat.
#[derive(Clone, Debug, Default)]
pub struct Patch {
    pub erbij: Vec<Feit>,
    pub eraf: Vec<Feit>,
    pub nodig: Vec<Feit>,
    pub afwezig: Vec<Feit>,
}

impl Patch {
    /// `canonical_patch_hash` van IndentiaGraph: per feit de velden met lengte ervoor, de regels gesorteerd, elk gehasht met
    /// de lengte in 8 bytes. De besluitdienst tekent deze hash, dus de database merkt elke latere wijziging.
    pub fn hash(&self) -> String {
        let veld = |x: &str| format!("{}:{x}", x.len());
        let mut regels: Vec<String> = [
            ("insert", &self.erbij),
            ("delete", &self.eraf),
            ("require", &self.nodig),
            ("absent", &self.afwezig),
        ]
        .into_iter()
        .flat_map(|(op, l)| l.iter().map(move |f| (op, f)))
        .map(|(op, f)| {
            [
                veld(op),
                veld(&format!("<{}>", f.graaf)),
                veld(&format!("<{}>", f.s)),
                veld(&format!("<{}>", f.p)),
                veld(&f.o.nt()),
                veld(""),
                veld(""),
            ]
            .concat()
        })
        .collect();
        regels.sort_unstable();
        let mut h = Sha256::new();
        for r in regels {
            h.update((r.len() as u64).to_be_bytes());
            h.update(r.as_bytes());
        }
        h.finalize().iter().map(|b| format!("{b:02x}")).collect()
    }
}

/// Een padsegment zoals IndentiaGraph het zelf maakt voor `identity/{person|agent}/…`.
pub fn segment(id: &str) -> String {
    let mut uit = String::with_capacity(id.len());
    for c in id.chars() {
        let goed = if c.is_ascii() {
            c.is_ascii_alphanumeric() || "-._~!$&'()*+,;=:@".contains(c)
        } else {
            !c.is_control() && !c.is_whitespace()
        };
        if goed {
            uit.push(c);
        } else {
            let mut b = [0u8; 4];
            for x in c.encode_utf8(&mut b).bytes() {
                uit.push_str(&format!("%{x:02X}"));
            }
        }
    }
    uit
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn termen_als_n_triples() {
        assert_eq!(
            Obj::Lit("a \"q\" \\ b\nc\té".into()).nt(),
            "\"a \\\"q\\\" \\\\ b\\nc\\té\""
        );
        assert_eq!(
            Obj::Xsd("3".into(), "integer").nt(),
            format!("\"3\"^^<{XSD}integer>")
        );
        assert_eq!(
            Obj::Triple("a:b".into(), "a:c".into(), "a:d".into()).nt(),
            "<<( <a:b> <a:c> <a:d> )>>"
        );
    }

    #[test]
    fn de_hash_hangt_niet_af_van_de_volgorde_en_wel_van_de_soort() {
        let f = |p: &str| Feit {
            graaf: "https://g".into(),
            s: "https://s".into(),
            p: p.into(),
            o: Obj::Lit("v".into()),
        };
        let p = |erbij, eraf| {
            Patch {
                erbij,
                eraf,
                ..Default::default()
            }
            .hash()
        };
        assert_eq!(
            p(vec![f("https://a"), f("https://b")], vec![]),
            p(vec![f("https://b"), f("https://a")], vec![])
        );
        assert_ne!(
            p(vec![f("https://a")], vec![]),
            p(vec![], vec![f("https://a")])
        );
    }

    #[test]
    fn een_naam_kan_het_pad_niet_verlaten() {
        assert_eq!(segment("leon@x.nl"), "leon@x.nl");
        assert_eq!(segment("a/../b c#d"), "a%2F..%2Fb%20c%23d");
    }
}
