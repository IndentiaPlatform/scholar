//! Klein HTTP-loket naar IndentiaDB. Een token komt per aanroep mee: een mens leest en schrijft met zijn eigen recht.

use crate::{Fout, Uitkomst};
use serde_json::Value;
use std::time::Duration;

#[derive(Clone)]
pub struct Ig {
    url: String,
    http: reqwest::Client,
}

/// Eén rij van een SELECT: variabele naar (soort, waarde).
pub type Rij = serde_json::Map<String, Value>;

pub fn waarde<'a>(r: &'a Rij, v: &str) -> &'a str {
    r.get(v)
        .and_then(|x| x.get("value"))
        .and_then(Value::as_str)
        .unwrap_or("")
}

impl Ig {
    pub fn new(url: &str) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(90))
            .build()
            .expect("http-client");
        Ig {
            url: url.trim_end_matches('/').to_string(),
            http,
        }
    }

    async fn vraag(&self, token: &str, pad: &str, soort: &str, body: String) -> Uitkomst<String> {
        let mut poging = 0u64;
        loop {
            let r = self
                .http
                .post(format!("{}{pad}", self.url))
                .bearer_auth(token)
                .header("content-type", soort)
                .header(
                    "accept",
                    if pad == "/sparql" {
                        "application/sparql-results+json"
                    } else {
                        "application/json"
                    },
                )
                .body(body.clone())
                .send()
                .await
                .map_err(|_| Fout::new(503, "IndentiaDB is niet bereikbaar."))?;
            let status = r.status().as_u16();
            let t = r
                .text()
                .await
                .map_err(|_| Fout::new(503, "IndentiaDB brak het antwoord af."))?;
            if (200..300).contains(&status) {
                return Ok(t);
            }
            // De database vraagt hier zelf om een herhaling en heeft dan nog niets toegepast.
            if status == 503 && t.to_ascii_lowercase().contains("retry") && poging < 8 {
                poging += 1;
                tokio::time::sleep(Duration::from_millis(100 * poging)).await;
                continue;
            }
            return Err(Fout::new(status, t.chars().take(900).collect::<String>()));
        }
    }

    pub async fn select(&self, token: &str, vraag: &str) -> Uitkomst<Vec<Rij>> {
        let t = self
            .vraag(
                token,
                "/sparql",
                "application/sparql-query",
                vraag.to_string(),
            )
            .await?;
        let v: Value = serde_json::from_str(&t)
            .map_err(|_| Fout::new(502, "IndentiaDB gaf geen leesbaar antwoord."))?;
        Ok(v.pointer("/results/bindings")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|r| r.as_object().cloned()).collect())
            .unwrap_or_default())
    }

    pub async fn post(&self, token: &str, pad: &str, body: &Value) -> Uitkomst<Value> {
        let t = self
            .vraag(token, pad, "application/json", body.to_string())
            .await?;
        serde_json::from_str(&t)
            .map_err(|_| Fout::new(502, "IndentiaDB gaf geen leesbaar antwoord."))
    }

    /// Rechtstreeks SPARQL UPDATE. De toepassing gebruikt dit nooit; de proeven gebruiken het om eromheen te willen.
    pub async fn update(&self, token: &str, tekst: &str) -> Uitkomst<()> {
        self.vraag(
            token,
            "/update",
            "application/sparql-update",
            tekst.to_string(),
        )
        .await
        .map(|_| ())
    }
}
