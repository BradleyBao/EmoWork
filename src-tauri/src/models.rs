use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mood {
    Happy,
    Calm,
    Tired,
    Stressed,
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

// A check-in is a conversation. Sleeping and one-shot clicks aren't replies.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CheckInReaction {
    Happy,
    Idle,
    Appease,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename = "check_in")]
pub struct CheckInReply {
    pub mood: Mood,
    pub state: CheckInReaction,
    pub message: String,
    pub source: ReplySource,
}

impl From<Mood> for CheckInReply {
    fn from(mood: Mood) -> Self {
        let (state, message) = match mood {
            Mood::Happy => (CheckInReaction::Happy, "A little song for you!"),
            Mood::Calm => (CheckInReaction::Idle, "I'll keep you company."),
            Mood::Tired => (
                CheckInReaction::Appease,
                "Want to rest your eyes for a minute?",
            ),
            Mood::Stressed => (
                CheckInReaction::Appease,
                "Want to take a slow breath together?",
            ),
        };
        Self {
            mood,
            state,
            message: message.into(),
            source: ReplySource::Local,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Activity {
    Waiting,
    Stopped,
    Active,
    Idle,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
enum PassiveState {
    Idle,
    Sleeping,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename = "passive", rename_all = "camelCase")]
pub struct PassiveDirective {
    activity: Activity,
    estimated_mood: Option<Mood>,
    state: PassiveState,
}

impl PassiveDirective {
    /// Only a separate estimator can supply a mood. Inactivity alone never implies one.
    pub fn new(activity: Activity, estimated_mood: Option<Mood>) -> Self {
        let estimated_mood = match activity {
            Activity::Active | Activity::Idle => estimated_mood,
            Activity::Waiting | Activity::Stopped => None,
        };
        let state = match (activity, estimated_mood) {
            (Activity::Idle, _) | (_, Some(Mood::Tired)) => PassiveState::Sleeping,
            _ => PassiveState::Idle,
        };
        Self {
            activity,
            estimated_mood,
            state,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn passive_tiredness_can_nap_without_creating_a_check_in() {
        let estimate = PassiveDirective::new(Activity::Active, Some(Mood::Tired));
        assert_eq!(
            to_value(estimate).unwrap(),
            json!({
                "kind": "passive", "activity": "active", "estimatedMood": "tired", "state": "sleeping"
            })
        );
        let reply = to_value(CheckInReply::from(Mood::Tired)).unwrap();
        assert_eq!(reply["kind"], "check_in");
        assert_eq!(reply["state"], "appease");
        assert!(reply.get("estimatedMood").is_none());
    }

    #[test]
    fn activity_never_invents_a_mood_and_stopping_clears_estimates() {
        for (activity, estimate, state) in [
            (Activity::Active, None, "idle"),
            (Activity::Idle, None, "sleeping"),
            (Activity::Waiting, Some(Mood::Tired), "idle"),
            (Activity::Stopped, Some(Mood::Tired), "idle"),
        ] {
            let value = to_value(PassiveDirective::new(activity, estimate)).unwrap();
            assert_eq!(
                value,
                json!({
                    "kind":"passive", "activity":activity, "estimatedMood":null, "state":state
                })
            );
        }
    }
}
