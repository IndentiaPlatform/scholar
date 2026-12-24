//! Verse sleutels voor één start van de wiki: twee diensttokens voor IndentiaDB, de sleutel waarmee de motor zich bij de
//! besluitdienst meldt en het sleutelpaar waarmee die besluiten tekent. In een pod staan ze op een geheugenvolume en
//! verdwijnen ze met de pod; niemand hoeft ze te kennen of te bewaren.

use crate::tekst::sha256;
use anyhow::Context;
use ed25519_dalek::pkcs8::{spki::der::pem::LineEnding, EncodePrivateKey};
use ed25519_dalek::SigningKey;
use serde_json::json;
use std::io::{Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

/// Wie de besluiten tekent. IndentiaDB kent alleen deze naam met de sleutel uit `jwks.json`.
pub const KID: &str = "scholar-wiki";

pub fn b64url(b: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    b.chunks(3)
        .flat_map(|c| {
            let n = c.iter().fold(0u32, |n, x| n << 8 | u32::from(*x)) << (8 * (3 - c.len()));
            (0..=c.len()).map(move |i| T[(n >> (18 - 6 * i) & 63) as usize] as char)
        })
        .collect()
}

fn toeval() -> anyhow::Result<[u8; 32]> {
    let mut b = [0u8; 32];
    std::fs::File::open("/dev/urandom")?.read_exact(&mut b)?;
    Ok(b)
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Leesbaar voor de groep van de pod, want elke container kan een andere gebruiker hebben. Nooit voor anderen.
fn schrijf(map: &Path, naam: &str, inhoud: &str) -> anyhow::Result<()> {
    let p = map.join(naam);
    std::fs::create_dir_all(p.parent().context("map")?)?;
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o640)
        .open(&p)
        .with_context(|| p.display().to_string())?;
    f.write_all(inhoud.as_bytes())?;
    Ok(())
}

pub fn maak(map: &Path, tenant: &str) -> anyhow::Result<()> {
    let paar = SigningKey::from_bytes(&toeval()?);
    let app = hex(&toeval()?);
    for wie in ["beheer", "dienst"] {
        schrijf(
            map,
            &format!("tokens/{wie}"),
            &format!("igsvc_{}", hex(&toeval()?)),
        )?;
    }
    schrijf(map, "motor/app-sleutel", &app)?;
    schrijf(
        map,
        "besluit/sleutel.pem",
        &paar.to_pkcs8_pem(LineEnding::LF)?,
    )?;
    let apps = json!([{
        "app": "scholar-wiki",
        "credential_sha256": sha256(&app),
        "prefixes": ["https://id.indentia.ai/sources/{tenant}/"],
        "action_prefixes": ["wiki."],
        "tenants": [tenant],
        "opa_path": "/v1/data/indentia/wiki/actions/decision",
    }]);
    schrijf(map, "besluit/apps.json", &apps.to_string())?;
    let x = b64url(paar.verifying_key().as_bytes());
    let jwks = json!({"keys": [{"kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "use": "sig", "kid": KID, "x": x}]});
    schrijf(map, "jwks/jwks.json", &jwks.to_string())?;
    println!("sleutels gemaakt voor {tenant}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::pkcs8::DecodePrivateKey;
    use serde_json::Value;

    #[test]
    fn elke_start_nieuwe_sleutels_die_bij_elkaar_horen() {
        let map = std::env::temp_dir().join(format!("wiki-sleutels-{}", uuid::Uuid::new_v4()));
        let lees = |n: &str| std::fs::read_to_string(map.join(n)).unwrap();
        let json = |n: &str| serde_json::from_str::<Value>(&lees(n)).unwrap();
        maak(&map, "demo").unwrap();
        let eerst = lees("tokens/dienst");
        assert_eq!(eerst.len(), 70);
        assert_ne!(eerst, lees("tokens/beheer"));
        let paar = SigningKey::from_pkcs8_pem(&lees("besluit/sleutel.pem")).unwrap();
        let sleutel = &json("jwks/jwks.json")["keys"][0];
        assert_eq!(sleutel["x"], b64url(paar.verifying_key().as_bytes()));
        // De privésleutel van de tekenaar staat niet in het deel dat de database leest.
        assert!(sleutel["d"].is_null());
        assert_eq!(
            json("besluit/apps.json")[0]["credential_sha256"],
            sha256(&lees("motor/app-sleutel"))
        );
        maak(&map, "demo").unwrap();
        assert_ne!(eerst, lees("tokens/dienst"));
        std::fs::remove_dir_all(map).unwrap();
    }

    #[test]
    fn b64url_zonder_opvulling() {
        assert_eq!(b64url(b"f"), "Zg");
        assert_eq!(b64url(b"foobar"), "Zm9vYmFy");
        assert_eq!(b64url(&[251, 255]), "-_8");
    }
}
