// gpui/crates/rhosocial-webui-demo/src/chat/mod.rs
//
// The chat client: SSE parsing, the timeline model and the HTTP backend that
// speaks the existing demo server's protocol.

pub mod backend;
pub mod model;
pub mod sse;

pub use backend::{BackendEvent, ChatBackend};
pub use model::{ChatMessage, ChatState, FollowUp, MessagePart, MessageRole};
