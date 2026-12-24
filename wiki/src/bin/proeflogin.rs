//! Alleen voor lokaal draaien en testen. Geeft zonder wachtwoord een token uit voor vier proefpersonen, zodat de rest van
//! de keten (IndentiaDB, besluitdienst, kennisbank) met echte handtekeningen werkt. Luistert alleen op 127.0.0.1.

use axum::{extract::Path, http::StatusCode, routing::get, Json, Router};
use ed25519_dalek::{pkcs8::EncodePrivateKey, SigningKey};
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use scholar_wiki::{sleutels::b64url, tekst::sha256};
use serde_json::{json, Value};
use std::sync::Arc;

const PERSONEN: [(&str, &str, &str); 4] = [
    ("lot", "Lot", "lezer"),
    ("rob", "Rob", "redacteur"),
    ("bea", "Bea", "beoordelaar"),
    ("bram", "Bram", "beoordelaar"),
];

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let env = |n: &str, d: &str| std::env::var(n).unwrap_or_else(|_| d.into());
    let (issuer, tenant, adres) = (
        env("PROEFLOGIN_ISSUER", "http://127.0.0.1:7496"),
        env("PROEFLOGIN_TENANT", "demo"),
        env("PROEFLOGIN_ADRES", "127.0.0.1:7496"),
    );
    anyhow::ensure!(
        adres.starts_with("127.0.0.1:"),
        "de proeflogin luistert alleen op 127.0.0.1"
    );
    // Het zaad blijft gelijk over een herstart heen, anders kent de database de sleutel niet meer.
    let zaad = std::fs::read(env("PROEFLOGIN_ZAAD", ""))?;
    anyhow::ensure!(
        zaad.len() >= 32,
        "PROEFLOGIN_ZAAD wijst naar een bestand met minstens 32 bytes"
    );
    let geheim: [u8; 32] =
        std::array::from_fn(|i| zaad[i] ^ zaad.get(i + 32).copied().unwrap_or(0));
    let sleutel = SigningKey::from_bytes(&geheim);
    let x = b64url(sleutel.verifying_key().as_bytes());
    let kid = format!("proef-{}", &sha256(&x)[..12]);
    let tekenaar = Arc::new(EncodingKey::from_ed_der(sleutel.to_pkcs8_der()?.as_bytes()));
    let jwks = json!({"keys": [{"kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "use": "sig", "kid": kid, "x": x}]});
    let app = Router::new()
        .route("/jwks", get(move || async move { Json(jwks) }))
        .route("/personen", get(|| async { Json(PERSONEN.map(|(id, naam, rol)| json!({"id": id, "naam": naam, "rol": rol}))) }))
        .route("/token/{wie}", get(move |Path(wie): Path<String>| async move {
            let (id, naam, rol) = PERSONEN.into_iter().find(|p| p.0 == wie).ok_or(StatusCode::NOT_FOUND)?;
            let nu = chrono::Utc::now().timestamp();
            let c = json!({"iss": issuer, "aud": "scholar-wiki", "sub": id, "name": naam, "act": {"sub": id}, "principals": [], "iat": nu, "nbf": nu - 5, "exp": nu + 8 * 3600, "roles": [format!("wiki:{rol}")], "urn:indentia:tenant": tenant});
            let mut h = Header::new(Algorithm::EdDSA);
            h.kid = Some(kid.clone());
            encode(&h, &c, &tekenaar).map(|t| Json::<Value>(json!({"token": t}))).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
        }));
    axum::serve(tokio::net::TcpListener::bind(&adres).await?, app).await?;
    Ok(())
}
