use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mood {
    Happy,
    Calm,
    Tired,
    Stressed,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PetState {
    Idle,
    Interacting,
    Sleeping,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Personality {
    Default,
    Calm,
    Energetic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ReplySource {
    Local,
    OpenAi,
    MissingKey,
    Fallback,
}

#[derive(Debug, Clone, Serialize)]
pub struct PetDirective {
    pub state: PetState,
    pub message: String,
    pub source: ReplySource,
}

impl From<Mood> for PetDirective {
    fn from(mood: Mood) -> Self {
        let (state, message) = match mood {
            Mood::Happy => (PetState::Interacting, "A happy little wing flap for you!"),
            Mood::Calm => (PetState::Idle, "I'll keep you company."),
            Mood::Tired => (PetState::Sleeping, "Want to rest your eyes for a minute?"),
            Mood::Stressed => (
                PetState::Interacting,
                "Want to take a slow breath together?",
            ),
        };
        Self {
            state,
            message: message.into(),
            source: ReplySource::Local,
        }
    }
}
