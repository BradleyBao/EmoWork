//! Read only the fields used by the local preview. Participant owns enrollment.
use p256::{
    ecdsa::{Signature, VerifyingKey, signature::Verifier},
    pkcs8::DecodePublicKey,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{Cursor, Read},
    path::Path,
};
use zip::ZipArchive;

const INVALID: &str = "Invalid or unsupported OpenStudyKit package. Check the original .osk file.";
const MAX_PACKAGE: u64 = 22 * 1024 * 1024;

#[derive(Clone, Deserialize, Serialize, PartialEq, Debug)]
#[serde(rename_all(deserialize = "PascalCase", serialize = "camelCase"))]
pub(crate) struct Study {
    // Equality must also catch changes to consent or metadata hidden from the UI.
    #[serde(skip)]
    fingerprint: [u8; 32],
    #[serde(skip_serializing)]
    id: uuid::Uuid,
    title: String,
    #[serde(default)]
    pub(super) collect_idle_activity: bool,
    #[serde(default = "default_threshold")]
    pub(super) idle_threshold_seconds: u16,
    timing_mode: String,
    #[serde(default)]
    duration_minutes: u32,
    #[serde(default)]
    weekly_sessions: Vec<Slot>,
    data_destination: String,
    #[serde(default = "require_code")]
    require_verification_code: bool,
    #[serde(default)]
    collect_window_activity: bool,
    #[serde(default)]
    collect_mouse_activity: bool,
    #[serde(
        default,
        rename(deserialize = "MouseOptions"),
        deserialize_with = "coordinates"
    )]
    mouse_coordinates: bool,
    #[serde(default)]
    collect_keyboard_metadata: bool,
    #[serde(default)]
    keyboard_precise_logging: bool,
    #[serde(default)]
    record_session_lock: bool,
    #[serde(default)]
    record_system_sleep: bool,
    #[serde(
        default,
        rename(deserialize = "Questionnaire"),
        deserialize_with = "external_questionnaire"
    )]
    external_questionnaire: bool,
}

fn external_questionnaire<'de, D: serde::Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    #[derive(Deserialize)]
    struct Questionnaire {
        #[serde(rename = "ExternalUrl")]
        url: Option<String>,
    }
    Ok(Option::<Questionnaire>::deserialize(d)?
        .and_then(|q| q.url)
        .is_some_and(|url| !url.trim().is_empty()))
}

fn require_code() -> bool {
    true
}
fn default_threshold() -> u16 {
    60
}

fn coordinates<'de, D: serde::Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    #[derive(Deserialize)]
    struct MouseOptions {
        #[serde(default, rename = "Coordinates")]
        coordinates: bool,
    }
    Ok(Option::<MouseOptions>::deserialize(d)?.is_some_and(|opts| opts.coordinates))
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Debug)]
#[serde(rename_all(deserialize = "PascalCase", serialize = "camelCase"))]
struct Slot {
    day: u8,
    start_time: String,
    end_time: String,
}

pub(super) fn load(path: &Path) -> Result<Study, &'static str> {
    let file = File::open(path)
        .map_err(|_| "Place EmoWork.osk on your Desktop and allow read access, then retry.")?;
    let mut bytes = Vec::new();
    if !file.metadata().map_err(|_| INVALID)?.is_file() {
        return Err(INVALID);
    }
    file.take(MAX_PACKAGE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| INVALID)?;
    if bytes.len() as u64 > MAX_PACKAGE {
        return Err(INVALID);
    }
    parse(&bytes)
}

fn parse(bytes: &[u8]) -> Result<Study, &'static str> {
    // Studio writes small, comment-free ZIP32 packages. Bound the central
    // directory before parsing, then check zip's name map didn't fold duplicates.
    let end = bytes.last_chunk::<22>().ok_or(INVALID)?;
    let count = u16::from_le_bytes([end[10], end[11]]) as usize;
    if !end.starts_with(b"PK\x05\x06") || end[20..] != [0, 0] || !(3..=8).contains(&count) {
        return Err(INVALID);
    }
    let mut zip = ZipArchive::new(Cursor::new(bytes)).map_err(|_| INVALID)?;
    if zip.len() != count || zip.zip64_comment().is_some() {
        return Err(INVALID);
    }
    let has_pdf = zip.index_for_name("consent/document.pdf").is_some();
    let mut entry = |name: &str, max: u64| -> Result<Vec<u8>, &'static str> {
        let file = zip.by_name(name).map_err(|_| INVALID)?;
        let size = file.size();
        if size > max || !file.is_file() {
            return Err(INVALID);
        }
        let mut data = Vec::new();
        file.take(size + 1)
            .read_to_end(&mut data)
            .map_err(|_| INVALID)?;
        if data.len() as u64 != size {
            return Err(INVALID);
        }
        Ok(data)
    };
    let config = entry("experiment.json", 1024 * 1024)?;
    let pdf = if has_pdf {
        entry("consent/document.pdf", 20 * 1024 * 1024)?
    } else {
        Vec::new()
    };
    let key =
        VerifyingKey::from_public_key_der(&entry("signing-key.bin", 512)?).map_err(|_| INVALID)?;
    let signature = Signature::from_slice(&entry("signature.sig", 256)?).map_err(|_| INVALID)?;
    // Participant v0.2.0-beta.2 Shared/StudySignature.cs. The embedded public
    // key checks package integrity, it does not establish researcher identity.
    key.verify(&signed_data(&config, &pdf), &signature)
        .map_err(|_| "Study signature mismatch. Request a fresh .osk package.")?;
    let mut study: Study = serde_json::from_slice(&config).map_err(|_| INVALID)?;
    study.fingerprint = Sha256::digest(bytes).into();
    if study.title.trim().is_empty()
        || study.title.len() > 256
        || !(1..=3600).contains(&study.idle_threshold_seconds)
        || !matches!(study.data_destination.as_str(), "Csv" | "Sqlite")
        || !study.valid_schedule()
    {
        return Err(INVALID);
    }
    Ok(study)
}

fn signed_data(config: &[u8], pdf: &[u8]) -> Vec<u8> {
    let mut data = b"OpenStudyKit signed study v1".to_vec();
    data.extend(Sha256::digest(config));
    data.extend(Sha256::digest(pdf));
    data
}

impl Study {
    fn valid_schedule(&self) -> bool {
        match self.timing_mode.as_str() {
            "Weekly" => {
                let slots = &self.weekly_sessions;
                (1..=7).contains(&slots.len())
                    && slots.iter().enumerate().all(|(i, s)| {
                        s.day < 7
                            && !slots[..i].iter().any(|other| other.day == s.day)
                            && valid_time(&s.start_time)
                            && valid_time(&s.end_time)
                            && s.start_time < s.end_time
                    })
            }
            "Duration" => self.duration_minutes > 0,
            _ => false,
        }
    }
}

fn valid_time(time: &str) -> bool {
    let mut parts = time.split(':');
    [24, 60, 60].into_iter().all(|limit| {
        parts.next().is_some_and(|p| {
            p.len() == 2
                && p.bytes().all(|c| c.is_ascii_digit())
                && p.parse::<u8>().is_ok_and(|v| v < limit)
        })
    }) && parts.next().is_none()
}

#[cfg(test)]
mod tests;
