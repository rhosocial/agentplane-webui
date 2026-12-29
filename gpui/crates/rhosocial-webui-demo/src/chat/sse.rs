// gpui/crates/rhosocial-webui-demo/src/chat/sse.rs
//
// Server-sent events, parsed one line at a time so a streaming HTTP body can
// feed the UI without waiting for the response to end.

use serde_json::Value;

/// One dispatched server-sent event.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SseEvent {
    name: String,
    data: String,
    id: Option<String>,
}

impl SseEvent {
    pub fn new(name: &str, data: &str, id: Option<&str>) -> Self {
        Self {
            name: name.to_string(),
            data: data.to_string(),
            id: id.map(str::to_string),
        }
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn data(&self) -> &str {
        &self.data
    }

    pub fn id(&self) -> Option<&str> {
        self.id.as_deref()
    }

    /// The event payload as JSON; an unparsable payload is `null`.
    pub fn json(&self) -> Value {
        serde_json::from_str(&self.data).unwrap_or(Value::Null)
    }
}

/// Incremental parser: push one line, get an event back when a blank line
/// closes it.
#[derive(Clone, Debug, Default)]
pub struct SseParser {
    name: String,
    data: String,
    id: Option<String>,
    has_fields: bool,
}

impl SseParser {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push_line(&mut self, line: &str) -> Option<SseEvent> {
        if line.is_empty() {
            return self.take();
        }
        // Comments are heartbeats and keep-alives.
        if line.starts_with(':') {
            return None;
        }
        let (field, value) = line.split_once(':').unwrap_or((line, ""));
        let value = value.strip_prefix(' ').unwrap_or(value);
        match field {
            "event" => {
                self.name = value.to_string();
                self.has_fields = true;
            }
            "data" => {
                if !self.data.is_empty() {
                    self.data.push('\n');
                }
                self.data.push_str(value);
                self.has_fields = true;
            }
            "id" => {
                self.id = Some(value.to_string());
                self.has_fields = true;
            }
            // `retry` and unknown fields are ignored.
            _ => {}
        }
        None
    }

    fn take(&mut self) -> Option<SseEvent> {
        if !self.has_fields {
            return None;
        }
        self.has_fields = false;
        Some(SseEvent::new(
            &std::mem::take(&mut self.name),
            &std::mem::take(&mut self.data),
            self.id.take().as_deref(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_named_events_with_ids() {
        let mut parser = SseParser::new();
        assert_eq!(parser.push_line("id: 3-12"), None);
        assert_eq!(parser.push_line("event: content.delta"), None);
        assert_eq!(parser.push_line("data: {\"delta\": \"Hi\"}"), None);
        let event = parser.push_line("").expect("event");
        assert_eq!(event.name(), "content.delta");
        assert_eq!(event.id(), Some("3-12"));
        assert_eq!(event.json()["delta"], "Hi");
    }

    #[test]
    fn ignores_heartbeats_and_keeps_multiline_data() {
        let mut parser = SseParser::new();
        assert_eq!(parser.push_line(": heartbeat"), None);
        assert_eq!(parser.push_line("event: note"), None);
        assert_eq!(parser.push_line("data: first"), None);
        assert_eq!(parser.push_line("data: second"), None);
        let event = parser.push_line("").expect("event");
        assert_eq!(event.data(), "first\nsecond");
    }
}
