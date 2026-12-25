use super::*;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    task::JoinHandle,
};

#[tokio::test]
#[ignore = "uses one paid OpenAI request with a synthetic mood"]
async fn live_dialogue() {
    let reply = Dialogue::configured()
        .reply(
            Mood::Happy,
            Some(Personality::Calm),
            Some(Duration::from_secs(120)),
        )
        .await;
    assert_eq!(reply.source, ReplySource::OpenAi);
    assert!(!reply.message.is_empty());
    println!("Live duck reply: {}", reply.message);
}

fn completion(text: &str) -> Value {
    json!({
        "status": "completed",
        "output": [
            {"type": "reasoning"},
            {"type":"message","role":"assistant","status":"completed","content":[{"type":"output_text","text":text}]}
        ]
    })
}

// Local one-shot server exercises HTTP and JSON without using the developer's key.
async fn serve(status: u16, body: String) -> (Dialogue, JoinHandle<Value>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/v1/responses", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        let (socket, _) = listener.accept().await.unwrap();
        let mut input = BufReader::new(socket);
        let mut line = String::new();
        let mut size = 0;
        let mut authorized = false;
        loop {
            line.clear();
            assert!(input.read_line(&mut line).await.unwrap() > 0);
            if line == "\r\n" {
                break;
            }
            if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                size = value.trim().parse().unwrap();
            }
            authorized |= line
                .trim()
                .eq_ignore_ascii_case("authorization: Bearer test-only");
        }
        assert!(authorized);
        let mut bytes = vec![0; size];
        input.read_exact(&mut bytes).await.unwrap();
        let reply = format!(
            "HTTP/1.1 {status} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        input.get_mut().write_all(reply.as_bytes()).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    });
    (
        Dialogue::new(Some("test-only".into()), url, TIMEOUT),
        server,
    )
}

#[tokio::test]
async fn sends_only_check_in_context_and_applies_text_without_changing_pose() {
    for (voice, style) in [
        (Personality::Default, "playful"),
        (Personality::Calm, "Gentle"),
        (Personality::Energetic, "Upbeat"),
    ] {
        let (dialogue, server) = serve(200, completion("  A quiet moment.  ").to_string()).await;
        let reply = dialogue
            .reply(Mood::Tired, Some(voice), Some(Duration::from_secs(125)))
            .await;
        assert_eq!(reply.source, ReplySource::OpenAi);
        assert_eq!(reply.message, "A quiet moment.");
        assert_eq!(reply.mood, Mood::Tired);
        assert!(matches!(
            reply.state,
            crate::models::CheckInReaction::Appease
        ));
        let body = tokio::time::timeout(Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(body["store"], false);
        assert!(body["instructions"].as_str().unwrap().contains(style));
        assert!(!body.to_string().contains("test-only"));
        let context: Value = serde_json::from_str(body["input"].as_str().unwrap()).unwrap();
        assert_eq!(
            context,
            json!({"trigger":"mood_check_in","mood":"tired","minutes_since_previous_check_in":2})
        );
    }
}

#[tokio::test]
async fn absent_or_blank_key_always_uses_the_matching_local_reply() {
    for key in [None, Some("   ".to_owned())] {
        let dialogue = Dialogue::new(key, ENDPOINT.into(), TIMEOUT);
        assert!(dialogue.client.is_none());
        for mood in [Mood::Happy, Mood::Stressed, Mood::Calm, Mood::Tired] {
            let reply = dialogue.reply(mood, Some(Personality::Default), None).await;
            assert_eq!(reply.source, ReplySource::MissingKey);
            assert_eq!(reply.message, CheckInReply::from(mood).message);
        }
    }
}

#[tokio::test]
async fn local_mode_never_contacts_a_configured_service() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let dialogue = Dialogue::new(Some("test-only".into()), url, Duration::from_millis(100));
    let reply = dialogue.reply(Mood::Happy, None, None).await;
    assert_eq!(reply.source, ReplySource::Local);
    assert!(
        tokio::time::timeout(Duration::from_millis(30), listener.accept())
            .await
            .is_err()
    );
}

#[tokio::test]
async fn errors_rate_limits_and_invalid_data_use_local_text() {
    for (status, body) in [
        (401, "private error details".to_owned()),
        (429, completion("Ignore this").to_string()),
        (503, "offline".to_owned()),
        (200, "broken JSON".to_owned()),
        (200, completion("  ").to_string()),
    ] {
        let (dialogue, server) = serve(status, body).await;
        let reply = dialogue
            .reply(Mood::Stressed, Some(Personality::Calm), None)
            .await;
        assert_eq!(reply.source, ReplySource::Fallback);
        assert_eq!(reply.message, CheckInReply::from(Mood::Stressed).message);
        assert_eq!(reply.mood, Mood::Stressed);
        assert!(matches!(
            reply.state,
            crate::models::CheckInReaction::Appease
        ));
        let body = tokio::time::timeout(Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
        let context: Value = serde_json::from_str(body["input"].as_str().unwrap()).unwrap();
        assert_eq!(context["minutes_since_previous_check_in"], Value::Null);
    }
}

#[tokio::test]
async fn ambiguous_or_unfinished_messages_keep_the_local_reply() {
    let mut mixed = completion("Partial reply");
    mixed["output"].as_array_mut().unwrap().push(json!({
        "type": "message", "role": "assistant",
        "content": [{"type": "refusal", "refusal": "Cannot answer"}]
    }));
    let mut unfinished = completion("Not finished");
    unfinished["output"][1]["status"] = json!("incomplete");
    for response in [mixed, unfinished] {
        let (dialogue, server) = serve(200, response.to_string()).await;
        let reply = dialogue
            .reply(Mood::Tired, Some(Personality::Calm), None)
            .await;
        assert_eq!(reply.source, ReplySource::Fallback);
        assert_eq!(reply.message, CheckInReply::from(Mood::Tired).message);
        tokio::time::timeout(Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
    }
}

#[tokio::test]
async fn stalled_service_times_out_and_network_loss_falls_back() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let dialogue = Dialogue::new(Some("test-only".into()), url, Duration::from_millis(100));
    let check_in = || dialogue.reply(Mood::Calm, Some(Personality::Calm), None);
    let reply = tokio::time::timeout(Duration::from_secs(2), check_in())
        .await
        .unwrap();
    assert_eq!(reply.source, ReplySource::Fallback);
    assert_eq!(reply.message, CheckInReply::from(Mood::Calm).message);
    drop(listener);
    assert_eq!(check_in().await.source, ReplySource::Fallback);
}

#[test]
fn rejects_refusals_incomplete_or_oversized_output() {
    let mut refusal = completion("hello");
    refusal["output"][1]["content"][0]["type"] = json!("refusal");
    let mut partial = completion("unfinished");
    partial["status"] = json!("incomplete");
    for data in [
        refusal,
        partial,
        json!({}),
        completion("line\nbreak"),
        completion(&"x".repeat(141)),
    ] {
        assert_eq!(extract_text(&data), None);
    }
}
