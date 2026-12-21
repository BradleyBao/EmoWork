use super::*;
use p256::ecdsa::{SigningKey, signature::Signer};
use std::io::Write;
use zip::{ZipWriter, write::SimpleFileOptions};

#[test]
#[ignore = "requires the user's signed Desktop/EmoWork.osk"]
fn desktop_study() {
    let study = load(&std::env::home_dir().unwrap().join("Desktop/EmoWork.osk")).unwrap();
    assert!(study.collect_idle_activity);
    println!(
        "Signed package loaded, {} second idle threshold, {} schedule entries",
        study.idle_threshold_seconds,
        study.weekly_sessions.len()
    );
}

fn fixture(config: &[u8], pdf: &[u8], tamper: &str) -> Vec<u8> {
    use p256::pkcs8::EncodePublicKey;
    let signer = SigningKey::from_slice(&[7; 32]).unwrap();
    let key = p256::PublicKey::from(signer.verifying_key())
        .to_public_key_der()
        .unwrap();
    let sig: Signature = signer.sign(&signed_data(config, pdf));
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in [
        ("experiment.json", config),
        ("consent/document.pdf", pdf),
        ("signature.sig", &sig.to_bytes()[..]),
        ("signing-key.bin", key.as_bytes()),
    ] {
        if data.is_empty() {
            continue;
        }
        zip.start_file(name, SimpleFileOptions::default()).unwrap();
        zip.write_all(data).unwrap();
        if name == tamper {
            zip.write_all(b" ").unwrap();
        }
    }
    zip.finish().unwrap().into_inner()
}

const CONFIG: &[u8] = br#"{"Id":"fe2d83d6-167e-492b-b3ce-c6bc719d9ad2","Title":"Example","CollectIdleActivity":true,"IdleThresholdSeconds":76,"TimingMode":"Weekly","WeeklySessions":[{"Day":2,"StartTime":"06:30:00","EndTime":"20:30:00"}],"MouseOptions":{"Coordinates":true},"DataDestination":"Csv","Questionnaire":{"ExternalUrl":"private"},"Contact":"private","ConsentText":"private"}"#;

#[test]
fn signed_preview_limits_fields_and_requires_verification_by_default() {
    let info = parse(&fixture(CONFIG, b"", "")).unwrap();
    let json = serde_json::to_value(info).unwrap();
    assert_eq!(json["idleThresholdSeconds"], 76);
    assert_eq!(json["requireVerificationCode"], true);
    assert_eq!(json["mouseCoordinates"], true);
    assert_eq!(json["externalQuestionnaire"], true);
    assert_eq!(json["weeklySessions"][0]["day"], 2);
    assert!(json.get("id").is_none());
    assert!(json.get("fingerprint").is_none());
    assert!(!json.to_string().contains("private"));
}

#[test]
fn rejects_tampering_and_broken_packages() {
    assert!(parse(b"not a zip").is_err());
    let original = parse(&fixture(CONFIG, b"consent", "")).unwrap();
    let updated = parse(&fixture(CONFIG, b"new consent", "")).unwrap();
    assert_ne!(original, updated);
    for field in [
        "experiment.json",
        "consent/document.pdf",
        "signature.sig",
        "signing-key.bin",
    ] {
        assert!(parse(&fixture(CONFIG, b"consent", field)).is_err());
    }
    for (k, v) in [
        ("76", "3601"),
        ("76", "0"),
        ("06:30", "06:78"),
        ("20:30", "05:30"),
        ("Day\":2", "Day\":7"),
    ] {
        let bad = std::str::from_utf8(CONFIG).unwrap().replace(k, v);
        assert!(parse(&fixture(bad.as_bytes(), b"", "")).is_err());
    }
}

#[test]
fn rejects_duplicate_entry_names() {
    // The ZIP writer refuses duplicate names. Add a same-length alias, then
    // rename it in both ZIP headers to mimic a package with two valid configs.
    let mut zip = ZipWriter::new_append(Cursor::new(fixture(CONFIG, b"", ""))).unwrap();
    let alias = b"experiment.xson";
    zip.start_file("experiment.xson", SimpleFileOptions::default())
        .unwrap();
    zip.write_all(CONFIG).unwrap();
    let mut bytes = zip.finish().unwrap().into_inner();
    while let Some(index) = bytes.windows(alias.len()).position(|name| name == alias) {
        bytes[index..index + alias.len()].copy_from_slice(b"experiment.json");
    }
    assert!(parse(&bytes).is_err());
}

#[test]
fn rejects_oversized_entries_even_when_the_signature_is_valid() {
    let mut config = CONFIG.to_vec();
    config.resize(1024 * 1024 + 1, b' ');
    assert!(parse(&fixture(&config, b"", "")).is_err());
}

#[test]
fn enforces_one_session_per_day_and_positive_duration() {
    let mut config: serde_json::Value = serde_json::from_slice(CONFIG).unwrap();
    let slots = config["WeeklySessions"].as_array_mut().unwrap();
    slots.push(slots[0].clone());
    let signed =
        |value: &serde_json::Value| parse(&fixture(&serde_json::to_vec(value).unwrap(), b"", ""));
    assert!(signed(&config).is_err());
    config["WeeklySessions"] = serde_json::json!([]);
    assert!(signed(&config).is_err());
    config["TimingMode"] = serde_json::json!("Duration");
    assert!(signed(&config).is_err());
    config["DurationMinutes"] = serde_json::json!(30);
    assert_eq!(signed(&config).unwrap().duration_minutes, 30);
}
