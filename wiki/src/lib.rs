//! Een wiki uit artikelen, opgeslagen in IndentiaDB.
//!
//! Elke zin draagt een letterlijk citaat. Publiceren gaat langs vier sloten, en geen daarvan vertrouwt het vorige:
//! 1. deze dienst: het citaat staat woord voor woord in de bron, de getallen staan in het citaat, een keurder leest mee;
//! 2. de besluitdienst (abac-engine) tekent alleen als de rol klopt en het voorstel van een ander is;
//! 3. IndentiaDB: alleen een ingelogd mens zet iets op goedgekeurd, en de vormen in `ontologie/vormen.ttl` gelden in dezelfde transactie;
//! 4. de lezer: elke versie draagt de sha256 van haar inhoud in haar IRI, dus een wijziging buiten deze weg om valt op.

pub mod api;
pub mod besluit;
pub mod blik;
pub mod ig;
pub mod invoer;
pub mod keurder;
pub mod model;
pub mod okf;
pub mod opslag;
pub mod pagina;
pub mod rdf;
pub mod schrijver;
pub mod sleutels;
pub mod tekst;

/// Een fout die een gebruiker te zien krijgt: HTTP-status en een zin.
#[derive(Debug, Clone)]
pub struct Fout {
    pub status: u16,
    pub tekst: String,
}

impl Fout {
    pub fn new(status: u16, tekst: impl Into<String>) -> Self {
        Fout {
            status,
            tekst: tekst.into(),
        }
    }
}

impl std::fmt::Display for Fout {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} ({})", self.tekst, self.status)
    }
}

impl std::error::Error for Fout {}

pub type Uitkomst<T> = Result<T, Fout>;
