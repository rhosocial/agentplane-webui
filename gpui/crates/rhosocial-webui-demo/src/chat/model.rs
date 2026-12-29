// gpui/crates/rhosocial-webui-demo/src/chat/model.rs
//
// The chat timeline the SSE stream builds: messages, their parts, tool calls
// and artifacts. Applying an event returns whether anything visible changed.

use serde_json::Value;

use crate::chat::sse::SseEvent;

/// Who authored a message.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MessageRole {
    User,
    Assistant,
    Tool,
    System,
}

impl MessageRole {
    pub fn from_name(name: &str) -> Self {
        match name {
            "user" => MessageRole::User,
            "tool" => MessageRole::Tool,
            "system" => MessageRole::System,
            _ => MessageRole::Assistant,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            MessageRole::User => "You",
            MessageRole::Assistant => "Tessera",
            MessageRole::Tool => "Tool",
            MessageRole::System => "System",
        }
    }
}

/// One suggestion chip under an assistant message.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FollowUp {
    pub label: String,
    pub prompt: String,
}

/// A renderable piece of a message.
#[derive(Clone, Debug)]
pub enum MessagePart {
    Text {
        text: String,
    },
    Thinking {
        text: String,
        streaming: bool,
        duration_ms: Option<u64>,
    },
    Code {
        language: String,
        filename: Option<String>,
        code: String,
    },
    Tool {
        call_id: String,
        name: String,
        state: String,
        result: Option<String>,
        duration_ms: Option<u64>,
    },
    Artifact {
        artifact_id: String,
        title: String,
        version: u64,
    },
    FollowUps {
        suggestions: Vec<FollowUp>,
    },
    Table {
        caption: String,
        columns: Vec<String>,
        rows: Vec<Vec<String>>,
    },
    Error {
        message: String,
        retryable: bool,
    },
    Notice {
        label: String,
        detail: String,
    },
}

impl MessagePart {
    /// Build one part from the backend's `part` JSON. Artifacts already seen
    /// on the session supply the title of an artifact reference.
    pub fn from_json(part: &Value, artifacts: &[ArtifactSummary]) -> Option<Self> {
        let kind = part.get("type")?.as_str()?;
        Some(match kind {
            "text" => MessagePart::Text {
                text: part
                    .get("markdown")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            },
            "thinking" => MessagePart::Thinking {
                text: part
                    .get("text")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                streaming: part.get("state").and_then(Value::as_str) != Some("done"),
                duration_ms: part.get("durationMs").and_then(Value::as_u64),
            },
            "code" => MessagePart::Code {
                language: part
                    .get("language")
                    .and_then(Value::as_str)
                    .unwrap_or("text")
                    .to_string(),
                filename: part
                    .get("filename")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                code: part
                    .get("code")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            },
            "artifact" => {
                let artifact_id = part
                    .get("artifactId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let title = artifacts
                    .iter()
                    .find(|artifact| artifact.id == artifact_id)
                    .map(|artifact| artifact.title.clone())
                    .unwrap_or_else(|| artifact_id.clone());
                MessagePart::Artifact {
                    artifact_id,
                    title,
                    version: part.get("version").and_then(Value::as_u64).unwrap_or(0),
                }
            }
            "follow-ups" => MessagePart::FollowUps {
                suggestions: part
                    .get("suggestions")
                    .and_then(Value::as_array)
                    .map(|entries| {
                        entries
                            .iter()
                            .map(|entry| FollowUp {
                                label: entry
                                    .get("label")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_string(),
                                prompt: entry
                                    .get("prompt")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_string(),
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
            },
            "result-table" => MessagePart::Table {
                caption: part
                    .get("caption")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                columns: MessagePart::strings(part.get("columns")),
                rows: part
                    .get("rows")
                    .and_then(Value::as_array)
                    .map(|rows| {
                        rows.iter()
                            .map(|row| match row {
                                Value::Array(cells) => cells
                                    .iter()
                                    .map(MessagePart::cell_text)
                                    .collect::<Vec<String>>(),
                                other => vec![MessagePart::cell_text(other)],
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
            },
            "error" => MessagePart::Error {
                message: part
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("The run failed.")
                    .to_string(),
                retryable: part
                    .get("retryable")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            },
            "permission" => MessagePart::Notice {
                label: "Permission required".to_string(),
                detail: format!(
                    "Requires the {} role; the current role is {}.",
                    part.get("required").and_then(Value::as_str).unwrap_or("?"),
                    part.get("current").and_then(Value::as_str).unwrap_or("?"),
                ),
            },
            "confirm" => MessagePart::Notice {
                label: "Confirm action".to_string(),
                detail: format!(
                    "{} · {}",
                    part.get("action").and_then(Value::as_str).unwrap_or(""),
                    part.get("target").and_then(Value::as_str).unwrap_or(""),
                ),
            },
            "clarify" => MessagePart::Notice {
                label: "Clarification".to_string(),
                detail: part
                    .get("question")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            },
            "delegated-link" => MessagePart::Notice {
                label: "Delegated link".to_string(),
                detail: format!(
                    "{} · {}",
                    part.get("purpose").and_then(Value::as_str).unwrap_or(""),
                    part.get("displayOrigin")
                        .and_then(Value::as_str)
                        .unwrap_or(""),
                ),
            },
            "receipt" => MessagePart::Notice {
                label: "Receipt".to_string(),
                detail: format!(
                    "{} · {} rows · {} ms",
                    part.get("status").and_then(Value::as_str).unwrap_or(""),
                    part.get("rows").and_then(Value::as_u64).unwrap_or(0),
                    part.get("latencyMs").and_then(Value::as_u64).unwrap_or(0),
                ),
            },
            "preview" => MessagePart::Notice {
                label: "Preview".to_string(),
                detail: part
                    .get("kind")
                    .and_then(Value::as_str)
                    .unwrap_or("content")
                    .to_string(),
            },
            other => MessagePart::Notice {
                label: other.to_string(),
                detail: String::new(),
            },
        })
    }

    fn strings(value: Option<&Value>) -> Vec<String> {
        value
            .and_then(Value::as_array)
            .map(|entries| {
                entries
                    .iter()
                    .map(|entry| entry.as_str().unwrap_or_default().to_string())
                    .collect()
            })
            .unwrap_or_default()
    }

    fn cell_text(value: &Value) -> String {
        match value {
            Value::String(text) => text.clone(),
            Value::Null => String::new(),
            other => other.to_string(),
        }
    }
}

/// A message in the timeline.
#[derive(Clone, Debug)]
pub struct ChatMessage {
    id: String,
    role: MessageRole,
    parts: Vec<MessagePart>,
}

impl ChatMessage {
    pub fn new(id: &str, role: MessageRole) -> Self {
        Self {
            id: id.to_string(),
            role,
            parts: Vec::new(),
        }
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn role(&self) -> MessageRole {
        self.role
    }

    pub fn parts(&self) -> &[MessagePart] {
        &self.parts
    }

    fn push_part(&mut self, part: MessagePart) {
        self.parts.push(part);
    }

    fn last_part_mut(&mut self) -> Option<&mut MessagePart> {
        self.parts.last_mut()
    }

    fn part_mut(&mut self, index: usize) -> Option<&mut MessagePart> {
        self.parts.get_mut(index)
    }
}

/// The latest state of one artifact produced in the session.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ArtifactSummary {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub language: Option<String>,
    pub version: u64,
    pub content: String,
}

impl ArtifactSummary {
    pub fn new(id: &str, title: &str, kind: &str, language: Option<&str>) -> Self {
        Self {
            id: id.to_string(),
            title: title.to_string(),
            kind: kind.to_string(),
            language: language.map(str::to_string),
            version: 0,
            content: String::new(),
        }
    }

    fn update(&mut self, version: u64, content: &str) {
        self.version = version;
        self.content = content.to_string();
    }
}

/// The conversation as the UI needs it.
#[derive(Clone, Debug, Default)]
pub struct ChatState {
    session_id: Option<String>,
    connected: bool,
    running: bool,
    status: String,
    context_percent: f32,
    messages: Vec<ChatMessage>,
    artifacts: Vec<ArtifactSummary>,
}

impl ChatState {
    pub fn new() -> Self {
        Self {
            status: "Not connected".to_string(),
            ..Self::default()
        }
    }

    pub fn session_id(&self) -> Option<&str> {
        self.session_id.as_deref()
    }

    pub fn status(&self) -> &str {
        &self.status
    }

    pub fn is_connected(&self) -> bool {
        self.connected
    }

    pub fn is_running(&self) -> bool {
        self.running
    }

    pub fn context_percent(&self) -> f32 {
        self.context_percent
    }

    pub fn messages(&self) -> &[ChatMessage] {
        &self.messages
    }

    pub fn artifacts(&self) -> &[ArtifactSummary] {
        &self.artifacts
    }

    pub fn latest_artifact(&self) -> Option<&ArtifactSummary> {
        self.artifacts.last()
    }

    pub fn set_session(&mut self, session_id: &str) {
        self.session_id = Some(session_id.to_string());
    }

    pub fn fail(&mut self, error: &str) {
        self.status = format!("Backend error: {error}");
        self.running = false;
    }

    pub fn stream_ended(&mut self) {
        self.connected = false;
        self.running = false;
        self.status = "Stream closed".to_string();
    }

    /// Apply one server event; `true` when the view should repaint.
    pub fn apply(&mut self, event: &SseEvent) -> bool {
        let json = event.json();
        match event.name() {
            "stream.ready" => {
                self.connected = true;
                self.status = "Connected".to_string();
                if let Some(session) = json.get("sessionId").and_then(Value::as_str) {
                    self.session_id = Some(session.to_string());
                }
                true
            }
            "message.started" => {
                let id = json
                    .get("messageId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let role = MessageRole::from_name(
                    json.get("role")
                        .and_then(Value::as_str)
                        .unwrap_or("assistant"),
                );
                let mut message = ChatMessage::new(id, role);
                if let Some(text) = json.get("text").and_then(Value::as_str) {
                    message.push_part(MessagePart::Text {
                        text: text.to_string(),
                    });
                }
                self.messages.push(message);
                if role == MessageRole::Assistant {
                    self.running = true;
                }
                true
            }
            "part.added" => {
                let message_id = json
                    .get("messageId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let Some(part) = json
                    .get("part")
                    .and_then(|part| MessagePart::from_json(part, &self.artifacts))
                else {
                    return false;
                };
                self.message_or_create(&message_id).push_part(part);
                true
            }
            "part.updated" => {
                let message_id = json
                    .get("messageId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                self.update_part(message_id, json.get("part").unwrap_or(&Value::Null))
            }
            "content.delta" => {
                let message_id = json
                    .get("messageId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let delta = json
                    .get("delta")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if delta.is_empty() {
                    return false;
                }
                self.append_text(&message_id, delta);
                true
            }
            "thinking.delta" => {
                let message_id = json
                    .get("messageId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let delta = json
                    .get("delta")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if delta.is_empty() {
                    return false;
                }
                self.append_thinking(&message_id, delta);
                true
            }
            "tool.started" => {
                let name = json
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("tool")
                    .to_string();
                let call_id = json
                    .get("callId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let state = json
                    .get("state")
                    .and_then(Value::as_str)
                    .unwrap_or("running")
                    .to_string();
                self.attach_tool(MessagePart::Tool {
                    call_id,
                    name,
                    state,
                    result: None,
                    duration_ms: None,
                });
                true
            }
            "tool.updated" => {
                let call_id = json
                    .get("callId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let state = json
                    .get("state")
                    .and_then(Value::as_str)
                    .unwrap_or("running")
                    .to_string();
                self.update_tool(call_id, |state_field, _, _| *state_field = state.clone())
            }
            "tool.finished" => {
                let call_id = json
                    .get("callId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let state = json
                    .get("state")
                    .and_then(Value::as_str)
                    .unwrap_or("succeeded")
                    .to_string();
                let result = json
                    .get("result")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let duration = json.get("durationMs").and_then(Value::as_u64);
                self.update_tool(call_id, move |state_field, result_field, duration_field| {
                    *state_field = state.clone();
                    *result_field = result.clone();
                    *duration_field = duration;
                })
            }
            "artifact.created" => {
                self.upsert_artifact(&json);
                true
            }
            "artifact.updated" => {
                self.upsert_artifact(&json);
                true
            }
            "context.updated" => {
                if let Some(percent) = json.get("percent").and_then(Value::as_f64) {
                    self.context_percent = percent as f32;
                    return true;
                }
                false
            }
            "message.finished" => {
                self.running = false;
                true
            }
            "done" => {
                self.running = false;
                true
            }
            "stream.end" => {
                self.stream_ended();
                true
            }
            "resync" => {
                self.status = "Resynced from snapshot".to_string();
                true
            }
            "elicitation.request" => {
                let message_id = json
                    .get("messageId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let message = json
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("The agent needs an answer.")
                    .to_string();
                self.message_or_create(&message_id)
                    .push_part(MessagePart::Notice {
                        label: "Question".to_string(),
                        detail: message,
                    });
                true
            }
            _ => false,
        }
    }

    fn message_or_create(&mut self, id: &str) -> &mut ChatMessage {
        let index = match self.messages.iter().position(|message| message.id == id) {
            Some(index) => index,
            None => {
                self.messages
                    .push(ChatMessage::new(id, MessageRole::Assistant));
                self.messages.len() - 1
            }
        };
        &mut self.messages[index]
    }

    fn append_text(&mut self, message_id: &str, delta: &str) {
        let message = self.message_or_create(message_id);
        if let Some(MessagePart::Text { text }) = message.last_part_mut() {
            text.push_str(delta);
        } else {
            message.push_part(MessagePart::Text {
                text: delta.to_string(),
            });
        }
    }

    fn append_thinking(&mut self, message_id: &str, delta: &str) {
        let message = self.message_or_create(message_id);
        if let Some(MessagePart::Thinking { text, .. }) = message.last_part_mut() {
            text.push_str(delta);
        } else {
            message.push_part(MessagePart::Thinking {
                text: delta.to_string(),
                streaming: true,
                duration_ms: None,
            });
        }
    }

    fn update_part(&mut self, message_id: &str, part: &Value) -> bool {
        let Some(message) = self
            .messages
            .iter_mut()
            .find(|message| message.id == message_id)
        else {
            return false;
        };
        let kind = part.get("type").and_then(Value::as_str).unwrap_or_default();
        let mut changed = false;
        for index in 0..message.parts.len() {
            let Some(entry) = message.part_mut(index) else {
                continue;
            };
            if let MessagePart::Thinking {
                streaming,
                duration_ms,
                ..
            } = entry
            {
                if kind == "thinking" {
                    *streaming = part.get("state").and_then(Value::as_str) != Some("done");
                    *duration_ms = part.get("durationMs").and_then(Value::as_u64);
                    changed = true;
                }
            }
        }
        changed
    }

    fn attach_tool(&mut self, part: MessagePart) {
        let index = match self
            .messages
            .iter()
            .rposition(|message| message.role == MessageRole::Assistant)
        {
            Some(index) => index,
            None => {
                self.messages
                    .push(ChatMessage::new("tool-stream", MessageRole::Assistant));
                self.messages.len() - 1
            }
        };
        self.messages[index].push_part(part);
    }

    fn update_tool(
        &mut self,
        call_id: &str,
        update: impl Fn(&mut String, &mut Option<String>, &mut Option<u64>),
    ) -> bool {
        for message in &mut self.messages {
            for part in &mut message.parts {
                if let MessagePart::Tool {
                    call_id: id,
                    state,
                    result,
                    duration_ms,
                    ..
                } = part
                {
                    if id == call_id {
                        update(state, result, duration_ms);
                        return true;
                    }
                }
            }
        }
        false
    }

    fn upsert_artifact(&mut self, json: &Value) {
        let id = json
            .get("artifactId")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if id.is_empty() {
            return;
        }
        let version = json.get("version").and_then(Value::as_u64).unwrap_or(0);
        let content = json
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if let Some(artifact) = self.artifacts.iter_mut().find(|artifact| artifact.id == id) {
            artifact.update(version, content);
        } else {
            let mut artifact = ArtifactSummary::new(
                id,
                json.get("title").and_then(Value::as_str).unwrap_or(id),
                json.get("kind").and_then(Value::as_str).unwrap_or("code"),
                json.get("language").and_then(Value::as_str),
            );
            artifact.update(version, content);
            self.artifacts.push(artifact);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(name: &str, data: &str) -> SseEvent {
        SseEvent::new(name, data, None)
    }

    #[test]
    fn builds_a_streamed_message() {
        let mut state = ChatState::new();
        assert!(state.apply(&event(
            "message.started",
            r#"{"messageId":"asst_1","role":"assistant"}"#
        )));
        assert!(state.apply(&event(
            "part.added",
            r#"{"messageId":"asst_1","part":{"type":"text","markdown":""}}"#
        )));
        assert!(state.apply(&event(
            "content.delta",
            r#"{"messageId":"asst_1","delta":"Hello"}"#
        )));
        assert!(state.apply(&event(
            "content.delta",
            r#"{"messageId":"asst_1","delta":", world"}"#
        )));
        let message = &state.messages()[0];
        assert!(matches!(
            &message.parts()[0],
            MessagePart::Text { text } if text == "Hello, world"
        ));
    }

    #[test]
    fn tracks_tool_calls_and_artifacts() {
        let mut state = ChatState::new();
        state.apply(&event(
            "message.started",
            r#"{"messageId":"asst_1","role":"assistant"}"#,
        ));
        state.apply(&event(
            "tool.started",
            r#"{"callId":"call_1","name":"search","state":"running"}"#,
        ));
        state.apply(&event(
            "tool.finished",
            r#"{"callId":"call_1","state":"succeeded","result":"3 rows","durationMs":210}"#,
        ));
        state.apply(&event(
            "artifact.created",
            r#"{"artifactId":"a1","title":"tokens.css","kind":"code","version":1,"content":":root{}"}"#,
        ));
        assert!(state.update_tool("call_1", |_, result, duration| {
            assert_eq!(result.as_deref(), Some("3 rows"));
            assert_eq!(*duration, Some(210));
        }));
        assert_eq!(
            state.latest_artifact().map(|artifact| artifact.version),
            Some(1)
        );
    }

    #[test]
    fn a_bad_payload_never_panics() {
        let mut state = ChatState::new();
        assert!(!state.apply(&event("content.delta", "not json")));
        assert!(state.messages().is_empty());
    }
}
