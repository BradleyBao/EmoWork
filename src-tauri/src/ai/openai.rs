//! Only the check-in worker can request dialogue. The model supplies text, never actions.
use crate::models::{Mood, Personality, PetDirective, ReplySource};
use reqwest::{Client, redirect::Policy};
use serde_json::{Value, json};
use std::{env, path::Path, time::Duration};

const ENDPOINT: &str = "https://api.openai.com/v1/responses";
const TIMEOUT: Duration = Duration::from_secs(8);

pub(crate) struct Dialogue {
    key: Option<String>,
    client: Option<Client>,
    endpoint: String,
}

impl Dialogue {
    #[cfg(test)]
    pub(crate) fn offline() -> Self {
        Self::new(None, ENDPOINT.into(), TIMEOUT)
    }

    pub(crate) fn configured() -> Self {
        let key = env::var("OPENAI_API_KEY").ok().or_else(|| {
            // Never search the working directory of a packaged application.
            #[cfg(debug_assertions)]
            if let Some(key) = read_key(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../.env")) {
                return Some(key);
            }
            read_key(&env::home_dir()?.join(".config/emowork/.env"))
        });
        Self::new(key, ENDPOINT.into(), TIMEOUT)
    }

    fn new(key: Option<String>, endpoint: String, timeout: Duration) -> Self {
        let key = key.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
        let client = key.as_ref().and_then(|_| {
            Client::builder()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(3))
                .timeout(timeout)
                .build()
                .ok()
        });
        Self {
            key,
            client,
            endpoint,
        }
    }

    pub(crate) async fn reply(
        &self,
        mood: Mood,
        personality: Option<Personality>,
        since_last: Option<Duration>,
    ) -> PetDirective {
        let mut directive = PetDirective::from(mood);
        let Some(personality) = personality else {
            return directive;
        };
        directive.source = match &self.key {
            None => ReplySource::MissingKey,
            Some(key) => match self.generate(key, mood, personality, since_last).await {
                Some(message) => {
                    directive.message = message;
                    ReplySource::OpenAi
                }
                None => ReplySource::Fallback,
            },
        };
        directive
    }

    async fn generate(
        &self,
        key: &str,
        mood: Mood,
        personality: Personality,
        since_last: Option<Duration>,
    ) -> Option<String> {
        let voice = match personality {
            Personality::Default => "Warm and playful, with a little duck humor.",
            Personality::Calm => "Gentle and unhurried. Use quiet, reassuring language.",
            Personality::Energetic => {
                "Upbeat and encouraging. Celebrate small wins without pressure."
            }
        };
        let context = json!({
            "trigger": "mood_check_in",
            "mood": mood,
            "minutes_since_previous_check_in": since_last.map(|d| d.as_secs() / 60),
        });
        let body = json!({
            "model": "gpt-4.1-mini",
            "store": false,
            "max_output_tokens": 64,
            "instructions": format!(
                "You are a tiny campus duck keeping someone company while they work. {voice} \
                 Respond to their reported mood in one English sentence under 100 characters. \
                 A null interval means their first check-in. For frequent check-ins keep it brief. \
                 Never assume how long they have worked, diagnose them, or mention measurements. \
                 Use plain text without labels or quotes."
            ),
            "input": context.to_string(),
        });
        // Discard errors and provider bodies here. Never forward them or credentials to the webview.
        let response = self
            .client
            .as_ref()?
            .post(&self.endpoint)
            .bearer_auth(key)
            .json(&body)
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        extract_text(&response.json::<Value>().await.ok()?)
    }
}

fn read_key(path: &Path) -> Option<String> {
    dotenvy::from_path_iter(path)
        .ok()?
        .flatten()
        .find(|(name, _)| name == "OPENAI_API_KEY")
        .map(|(_, key)| key)
}

fn extract_text(response: &Value) -> Option<String> {
    if response["status"] != "completed" {
        return None;
    }
    // A second message can contain a refusal even when the first has usable text.
    let mut messages = response["output"]
        .as_array()?
        .iter()
        .filter(|item| item["type"] == "message");
    let message = messages.next()?;
    if messages.next().is_some()
        || message["role"] != "assistant"
        || message
            .get("status")
            .is_some_and(|status| status != "completed")
    {
        return None;
    }
    let content = message["content"].as_array()?;
    let [part] = content.as_slice() else {
        return None;
    };
    if part["type"] != "output_text" {
        return None;
    }
    let text = part["text"].as_str()?.trim();
    if text.is_empty() || text.chars().count() > 140 || text.chars().any(char::is_control) {
        return None;
    }
    Some(text.to_owned())
}

#[cfg(test)]
mod tests;
