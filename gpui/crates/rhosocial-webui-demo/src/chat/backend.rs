// gpui/crates/rhosocial-webui-demo/src/chat/backend.rs
//
// Talks to the existing Python demo server, unchanged: the same JSON routes
// and the same SSE stream the browser pages consume. Requests run on worker
// threads and report back through an async channel the UI drains.

use std::io::{BufRead, BufReader};

use async_channel::Sender;
use serde_json::{Value, json};

use crate::chat::sse::{SseEvent, SseParser};

/// What a background request reports back to the UI.
#[derive(Clone, Debug)]
pub enum BackendEvent {
    SessionStarted(String),
    Event(SseEvent),
    Failed(String),
    StreamEnded,
}

/// HTTP client for the demo server.
#[derive(Clone, Debug)]
pub struct ChatBackend {
    base_url: String,
}

impl ChatBackend {
    pub fn new(base_url: &str) -> Self {
        Self {
            base_url: base_url.trim_end_matches('/').to_string(),
        }
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    /// Create a session and stream its events until the stream closes.
    pub fn connect(&self, events: Sender<BackendEvent>) {
        self.connect_as("console", "console", events);
    }

    /// Create a session for one scenario and conversation, then stream it.
    pub fn connect_as(&self, scenario: &str, conversation: &str, events: Sender<BackendEvent>) {
        let backend = self.clone();
        let scenario = scenario.to_string();
        let conversation = conversation.to_string();
        std::thread::spawn(move || backend.run_session(&scenario, &conversation, events));
    }

    /// Post one user message to an existing session.
    pub fn send_message(&self, session: &str, text: &str, events: Sender<BackendEvent>) {
        let backend = self.clone();
        let session = session.to_string();
        let text = text.to_string();
        std::thread::spawn(move || {
            let result = ureq::post(&format!(
                "{}/chat/api/sessions/{}/messages",
                backend.base_url, session
            ))
            .send_json(json!({ "text": text }));
            if let Err(error) = result {
                let _ = events.send_blocking(BackendEvent::Failed(error.to_string()));
            }
        });
    }

    /// Approve or deny one tool call awaiting approval.
    pub fn decide_tool(
        &self,
        session: &str,
        call_id: &str,
        approve: bool,
        events: Sender<BackendEvent>,
    ) {
        let backend = self.clone();
        let session = session.to_string();
        let call_id = call_id.to_string();
        std::thread::spawn(move || {
            let decision = if approve { "approve" } else { "deny" };
            let result = ureq::post(&format!(
                "{}/chat/api/sessions/{}/tool-calls/{}",
                backend.base_url, session, call_id
            ))
            .send_json(json!({ "decision": decision }));
            if let Err(error) = result {
                let _ = events.send_blocking(BackendEvent::Failed(error.to_string()));
            }
        });
    }

    fn run_session(&self, scenario: &str, conversation: &str, events: Sender<BackendEvent>) {
        let session = match self.create_session(scenario, conversation) {
            Ok(session) => session,
            Err(error) => {
                let _ = events.send_blocking(BackendEvent::Failed(error));
                return;
            }
        };
        if events
            .send_blocking(BackendEvent::SessionStarted(session.clone()))
            .is_err()
        {
            return;
        }
        self.stream_events(&session, &events);
    }

    fn create_session(&self, scenario: &str, conversation: &str) -> Result<String, String> {
        let response = ureq::post(&format!("{}/chat/api/sessions", self.base_url))
            .send_json(json!({
                "scenario": scenario,
                "lang": "en",
                "role": "admin",
                "conversation": conversation,
            }))
            .map_err(|error| error.to_string())?;
        let payload: Value = response.into_json().map_err(|error| error.to_string())?;
        payload
            .get("sessionId")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| "the session response has no sessionId".to_string())
    }

    fn stream_events(&self, session: &str, events: &Sender<BackendEvent>) {
        let url = format!("{}/chat/api/sessions/{}/events", self.base_url, session);
        let response = match ureq::get(&url).call() {
            Ok(response) => response,
            Err(error) => {
                let _ = events.send_blocking(BackendEvent::Failed(error.to_string()));
                return;
            }
        };
        let reader = BufReader::new(response.into_reader());
        let mut parser = SseParser::new();
        for line in reader.lines() {
            let Ok(line) = line else {
                break;
            };
            if let Some(event) = parser.push_line(&line) {
                if events.send_blocking(BackendEvent::Event(event)).is_err() {
                    return;
                }
            }
        }
        let _ = events.send_blocking(BackendEvent::StreamEnded);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// End-to-end check against the unchanged demo server. Run it with the
    /// server up: `cargo test -p rhosocial-webui-demo -- --ignored`.
    #[test]
    #[ignore = "needs demo/server.py listening on 127.0.0.1:8765"]
    fn streams_a_scripted_reply_from_the_demo_server() {
        let backend = ChatBackend::new("http://127.0.0.1:8765");
        let (sender, receiver) = async_channel::unbounded();
        backend.connect(sender.clone());
        let session = match receiver.recv_blocking().expect("session event") {
            BackendEvent::SessionStarted(session) => session,
            other => panic!("expected a session, got {other:?}"),
        };
        backend.send_message(&session, "Summarize the design system", sender);

        let mut text = String::new();
        for _ in 0..10_000 {
            let event = receiver.recv_blocking().expect("stream event");
            match event {
                BackendEvent::Event(event) => match event.name() {
                    "content.delta" => text.push_str(
                        event
                            .json()
                            .get("delta")
                            .and_then(Value::as_str)
                            .unwrap_or_default(),
                    ),
                    "done" => break,
                    _ => {}
                },
                BackendEvent::Failed(error) => panic!("backend error: {error}"),
                _ => {}
            }
        }
        assert!(!text.is_empty(), "the scripted reply streamed some text");
    }
}
