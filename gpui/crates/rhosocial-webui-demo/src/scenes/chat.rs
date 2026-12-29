// gpui/crates/rhosocial-webui-demo/src/scenes/chat.rs
//
// Native counterpart of demo/chat-console.html, wired to the existing Python
// demo server: one session streamed over SSE, parts rendered as they arrive,
// tool approvals posted back, artifacts shown in the side panel.

use async_channel::Sender;
use gpui_kit::component::Sizable;
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::component::input::{Textarea, TextareaState};
use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, Context, Entity, FontWeight, Render, Styled, Window, div, px};
use gpui_webview::WebView;
use rhosocial_webui_gpui::I18n;
use rhosocial_webui_gpui::components::{Badge, Card};
use rhosocial_webui_gpui::theme::ResolvedTheme;

use crate::chat::{
    BackendEvent, ChatBackend, ChatMessage, ChatState, FollowUp, MessagePart, MessageRole,
};

/// Which chrome the chat renders with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChatLayout {
    /// Session rail, conversation and artifact panel: the console demo.
    Console,
    /// Conversation and composer only: the copilot's side rail.
    Rail,
}

/// The backend scenario a chat session starts.
#[derive(Clone, Debug)]
pub struct ChatProfile {
    scenario: String,
    conversation: String,
}

impl ChatProfile {
    pub fn new(scenario: &str, conversation: &str) -> Self {
        Self {
            scenario: scenario.to_string(),
            conversation: conversation.to_string(),
        }
    }

    pub fn console() -> Self {
        Self::new("console", "console")
    }

    pub fn copilot(conversation: &str) -> Self {
        Self::new("copilot", conversation)
    }
}

/// The live chat console: owns the session, the timeline and the composer.
pub struct ChatScene {
    backend: ChatBackend,
    state: ChatState,
    composer: Entity<TextareaState>,
    events: Option<Sender<BackendEvent>>,
    pending: Option<String>,
    i18n: I18n,
    browser: Option<Entity<WebView>>,
    browser_url: String,
    browser_error: Option<String>,
    layout: ChatLayout,
    profile: ChatProfile,
}

impl ChatScene {
    pub fn new(window: &mut Window, cx: &mut Context<Self>, i18n: I18n) -> Self {
        Self::with_layout(
            window,
            cx,
            i18n,
            ChatLayout::Console,
            ChatProfile::console(),
        )
    }

    /// The compact rail used beside a copilot work surface.
    pub fn rail(window: &mut Window, cx: &mut Context<Self>, i18n: I18n) -> Self {
        Self::with_layout(
            window,
            cx,
            i18n,
            ChatLayout::Rail,
            ChatProfile::copilot("copilot"),
        )
    }

    fn with_layout(
        window: &mut Window,
        cx: &mut Context<Self>,
        i18n: I18n,
        layout: ChatLayout,
        profile: ChatProfile,
    ) -> Self {
        let placeholder = i18n.t_or(
            "chat.composer.placeholder",
            "Message Tessera… (Enter sends, Shift+Enter is a new line)",
        );
        let composer = cx.new(|cx| TextareaState::new(window, cx).placeholder(placeholder.clone()));
        Self {
            backend: ChatBackend::new("http://127.0.0.1:8765"),
            state: ChatState::new(),
            composer,
            events: None,
            pending: None,
            i18n,
            browser: None,
            browser_url: String::new(),
            browser_error: None,
            layout,
            profile,
        }
    }

    /// Follow the shell's language; already-rendered parts pick it up on the
    /// next frame, the composer keeps the placeholder it was built with.
    pub fn set_language(&mut self, language: &str) {
        self.i18n.set_language(language);
    }

    /// Put text into the composer, for a work surface that hands its query to
    /// the conversation.
    pub fn prefill(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.composer
            .update(cx, |state, cx| state.set_value(text, window, cx));
        cx.notify();
    }

    fn t(&self, key: &str, fallback: &str) -> String {
        self.i18n.t_or(key, fallback)
    }

    // ---- session ----------------------------------------------------------

    fn start_stream(&mut self, cx: &mut Context<Self>) {
        if self.events.is_some() {
            return;
        }
        let (sender, receiver) = async_channel::unbounded::<BackendEvent>();
        self.events = Some(sender.clone());
        self.backend
            .connect_as(&self.profile.scenario, &self.profile.conversation, sender);
        cx.spawn(async move |this, cx| {
            while let Ok(event) = receiver.recv().await {
                let updated = this.update(cx, |this, cx| {
                    this.handle_backend_event(event, cx);
                });
                if updated.is_err() {
                    break;
                }
            }
        })
        .detach();
    }

    fn handle_backend_event(&mut self, event: BackendEvent, cx: &mut Context<Self>) {
        match event {
            BackendEvent::SessionStarted(session) => {
                self.state.set_session(&session);
                if let Some(text) = self.pending.take() {
                    if let Some(events) = &self.events {
                        self.backend.send_message(&session, &text, events.clone());
                    }
                }
            }
            BackendEvent::Event(event) => {
                self.state.apply(&event);
            }
            BackendEvent::Failed(error) => self.state.fail(&error),
            BackendEvent::StreamEnded => self.state.stream_ended(),
        }
        cx.notify();
    }

    fn send(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.composer.read(cx).value().trim().to_string();
        if text.is_empty() {
            return;
        }
        self.composer
            .update(cx, |state, cx| state.set_value("", window, cx));
        match self.state.session_id().map(str::to_string) {
            Some(session) => {
                if let Some(events) = &self.events {
                    self.backend.send_message(&session, &text, events.clone());
                }
            }
            None => {
                self.pending = Some(text);
                self.start_stream(cx);
            }
        }
        cx.notify();
    }

    fn decide_tool(&mut self, call_id: &str, approve: bool, cx: &mut Context<Self>) {
        let Some(session) = self.state.session_id().map(str::to_string) else {
            return;
        };
        let Some(events) = self.events.clone() else {
            return;
        };
        self.backend.decide_tool(&session, call_id, approve, events);
        cx.notify();
    }

    // ---- embedded browser -------------------------------------------------

    fn demo_page_url(&self, page: &str) -> String {
        format!("{}/demo/{}", self.backend.base_url(), page)
    }

    fn open_browser(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.browser.is_some() {
            return;
        }
        let url = self.demo_page_url("index.html");
        match WebView::build(wry::WebViewBuilder::new().with_url(url.clone()), window, cx) {
            Ok(view) => {
                self.browser = Some(cx.new(|_| view));
                self.browser_url = url;
                self.browser_error = None;
            }
            Err(error) => {
                eprintln!("webview unavailable: {error}");
                self.browser_error = Some(error.to_string());
            }
        }
        cx.notify();
    }

    /// Drop the native webview. The shell calls this when the chat scene is
    /// left, because a native child view outlives a GPUI element that stops
    /// being rendered.
    pub fn close_browser(&mut self, cx: &mut Context<Self>) {
        self.browser = None;
        self.browser_error = None;
        cx.notify();
    }

    fn navigate_browser(&mut self, page: &str, cx: &mut Context<Self>) {
        let url = self.demo_page_url(page);
        if let Some(browser) = &self.browser {
            browser.update(cx, |view, _| view.load_url(&url));
            self.browser_url = url;
            cx.notify();
        }
    }

    fn browser_preview(
        &self,
        theme: &ResolvedTheme,
        browser: Entity<WebView>,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let presets = [
            ("Gallery", "index.html"),
            ("Chat", "chat-console.html"),
            ("Slides", "chat-copilot-slides.html"),
        ];
        let mut chips = div().flex().items_center().gap(px(4.0));
        for (label, page) in presets {
            chips = chips.child(
                div()
                    .id(label)
                    .px(theme.space(2))
                    .py(px(1.0))
                    .rounded(theme.radius_pill())
                    .border_1()
                    .border_color(theme.border())
                    .text_xs()
                    .cursor_pointer()
                    .on_click(cx.listener(move |this, _, _, cx| this.navigate_browser(page, cx)))
                    .child(label),
            );
        }
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_h(px(0.0))
            .gap(theme.space(2))
            .p(theme.space(3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .child(
                        div()
                            .flex_1()
                            .min_w(px(0.0))
                            .overflow_hidden()
                            .text_xs()
                            .text_color(theme.muted())
                            .child(self.browser_url.clone()),
                    )
                    .child(chips),
            )
            .child(div().flex_1().min_h(px(0.0)).child(browser))
            .into_any_element()
    }

    // ---- layout -----------------------------------------------------------

    fn session_rail(&self, theme: &ResolvedTheme) -> impl IntoElement {
        let connected = self.state.is_connected();
        div()
            .flex()
            .flex_col()
            .gap(theme.space(2))
            .w(px(236.0))
            .h_full()
            .p(theme.space(3))
            .border_r_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(self.t("chat.conversations", "Conversations")),
                    )
                    .child(if connected {
                        Badge::new(self.t("chat.live", "live")).ok()
                    } else {
                        Badge::new(self.t("chat.offline", "offline")).warn()
                    }),
            )
            .child(
                Button::new("new-chat")
                    .label(self.t("chat.new", "New chat"))
                    .primary()
                    .small(),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .pt(theme.space(2))
                    .text_xs()
                    .text_color(theme.muted())
                    .child(format!(
                        "{} · {}",
                        self.t("chat.status", "status"),
                        self.state.status()
                    ))
                    .child(format!(
                        "{} · {}",
                        self.t("chat.session", "session"),
                        self.state.session_id().unwrap_or("not started")
                    ))
                    .child(format!(
                        "{} · {:.0}%",
                        self.t("chat.context", "context"),
                        self.state.context_percent()
                    )),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(1.0))
                    .p(theme.space(2))
                    .rounded(theme.radius_control())
                    .bg(theme.bg())
                    .text_sm()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child("Design system audit")
                    .child(
                        div()
                            .text_xs()
                            .font_weight(FontWeight::NORMAL)
                            .text_color(theme.muted())
                            .child("38 themes · shared tokens"),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(1.0))
                    .p(theme.space(2))
                    .rounded(theme.radius_control())
                    .text_sm()
                    .text_color(theme.muted())
                    .child("SSE resume semantics")
                    .child(div().text_xs().child("Last-Event-ID replay")),
            )
            .child(div().flex_1())
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .pt(theme.space(2))
                    .border_t_1()
                    .border_color(theme.border())
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_center()
                            .size(px(26.0))
                            .rounded(theme.radius_pill())
                            .bg(theme.accent())
                            .text_color(theme.on_accent())
                            .text_xs()
                            .font_weight(FontWeight::BOLD)
                            .child("RS"),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .text_xs()
                            .child("Rho Social")
                            .child(div().text_color(theme.muted()).child("admin")),
                    ),
            )
    }

    fn conversation(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let messages = self.state.messages().to_vec();
        let mut timeline = div()
            .id("chat-messages")
            .flex()
            .flex_col()
            .flex_1()
            .min_h(px(0.0))
            .overflow_y_scroll()
            .gap(theme.space(4))
            .p(theme.space(4));
        if messages.is_empty() {
            timeline = timeline.child(self.empty_state(theme));
        }
        for message in &messages {
            timeline = timeline.child(self.message(theme, message, cx));
        }
        if self.state.is_running() {
            timeline = timeline.child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .text_xs()
                    .text_color(theme.muted())
                    .child(
                        div()
                            .size(px(10.0))
                            .rounded(theme.radius_pill())
                            .bg(theme.accent()),
                    )
                    .child(self.t("chat.responding", "Tessera is responding…")),
            );
        }
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w(px(0.0))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(theme.space(3))
                    .px(theme.space(4))
                    .py(theme.space(3))
                    .border_b_1()
                    .border_color(theme.border())
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(div().font_weight(FontWeight::SEMIBOLD).child(
                                if self.layout == ChatLayout::Rail {
                                    "Tessera Copilot"
                                } else {
                                    "Tessera Console"
                                },
                            ))
                            .child(Badge::new(if self.layout == ChatLayout::Rail {
                                "copilot"
                            } else {
                                "console"
                            })),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                Badge::new(format!("context {:.0}%", self.state.context_percent()))
                                    .muted(),
                            )
                            .child(if self.state.is_running() {
                                Badge::new(self.t("chat.running", "running")).warn()
                            } else {
                                Badge::new(self.t("chat.idle", "idle")).ok()
                            }),
                    ),
            )
            .child(timeline)
            .child(self.composer(theme, cx))
    }

    fn empty_state(&self, theme: &ResolvedTheme) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .items_center()
            .gap(theme.space(2))
            .py(theme.space(6))
            .text_color(theme.muted())
            .child(div().text_size(px(24.0)).child("◇"))
            .child(
                div()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.text())
                    .child(self.t("chat.empty.title", "Start a scripted conversation")),
            )
            .child(div().text_sm().child(self.t(
                "chat.empty.body",
                "Run demo/server.py, type a message and press Send.",
            )))
    }

    fn message(
        &self,
        theme: &ResolvedTheme,
        message: &ChatMessage,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let parts: Vec<AnyElement> = message
            .parts()
            .iter()
            .map(|part| self.part(theme, part, cx))
            .collect();
        if message.role() == MessageRole::User {
            return div()
                .flex()
                .justify_end()
                .child(
                    div()
                        .max_w(px(560.0))
                        .px(theme.space(3))
                        .py(theme.space(2))
                        .rounded(theme.radius_card())
                        .bg(theme.accent())
                        .text_color(theme.on_accent())
                        .children(parts),
                )
                .into_any_element();
        }
        div()
            .flex()
            .gap(theme.space(2))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_center()
                    .size(px(26.0))
                    .flex_shrink_0()
                    .rounded(theme.radius_pill())
                    .bg(theme.surface())
                    .border_1()
                    .border_color(theme.border())
                    .text_xs()
                    .font_weight(FontWeight::BOLD)
                    .child("T"),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(theme.space(2))
                    .flex_1()
                    .min_w(px(0.0))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                div()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(message.role().label()),
                            )
                            .child(Badge::new(message.role().label().to_lowercase()).muted()),
                    )
                    .children(parts),
            )
            .into_any_element()
    }

    fn part(
        &self,
        theme: &ResolvedTheme,
        part: &MessagePart,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        match part {
            MessagePart::Text { text } => Self::text_block(text, theme.text()),
            MessagePart::Thinking {
                text,
                streaming,
                duration_ms,
            } => self.thinking_block(theme, text, *streaming, *duration_ms),
            MessagePart::Code {
                language,
                filename,
                code,
            } => self.code_block(theme, language, filename.as_deref(), code),
            MessagePart::Tool {
                call_id,
                name,
                state,
                result,
                duration_ms,
            } => self.tool_card(
                theme,
                call_id,
                name,
                state,
                result.as_deref(),
                *duration_ms,
                cx,
            ),
            MessagePart::Artifact {
                artifact_id,
                title,
                version,
            } => self.artifact_part(theme, artifact_id, title, *version),
            MessagePart::FollowUps { suggestions } => Self::follow_ups(theme, suggestions),
            MessagePart::Table {
                caption,
                columns,
                rows,
            } => Self::table(theme, caption, columns, rows),
            MessagePart::Error { message, retryable } => {
                Self::error_block(theme, message, *retryable)
            }
            MessagePart::Notice { label, detail } => Self::notice(theme, label, detail),
        }
    }

    fn text_block(text: &str, color: gpui_kit::Hsla) -> AnyElement {
        let mut column = div().flex().flex_col().gap(px(2.0));
        for line in text.split('\n') {
            if line.trim().is_empty() {
                column = column.child(div().h(px(6.0)));
            } else {
                column = column.child(div().text_sm().text_color(color).child(line.to_string()));
            }
        }
        column.into_any_element()
    }

    fn thinking_block(
        &self,
        theme: &ResolvedTheme,
        text: &str,
        streaming: bool,
        duration_ms: Option<u64>,
    ) -> AnyElement {
        let label = match (streaming, duration_ms) {
            (true, _) => self.t("chat.thinking", "Thinking…"),
            (false, Some(duration)) => {
                format!("{} {duration} ms", self.t("chat.thoughtFor", "Thought for"))
            }
            (false, None) => self.t("chat.thought", "Thought"),
        };
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .p(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.bg())
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child(label),
            )
            .child(
                div()
                    .text_sm()
                    .text_color(theme.muted())
                    .child(text.to_string()),
            )
            .into_any_element()
    }

    fn code_block(
        &self,
        theme: &ResolvedTheme,
        language: &str,
        filename: Option<&str>,
        code: &str,
    ) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.bg())
            .overflow_hidden()
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .px(theme.space(3))
                    .py(px(4.0))
                    .border_b_1()
                    .border_color(theme.border())
                    .text_xs()
                    .text_color(theme.muted())
                    .child(filename.unwrap_or(language).to_string())
                    .child(self.t("chat.copy", "copy")),
            )
            .child(
                div()
                    .id("chat-code")
                    .p(theme.space(3))
                    .overflow_x_scroll()
                    .font_family(theme.font_mono().primary_shared())
                    .text_sm()
                    .child(code.to_string()),
            )
            .into_any_element()
    }

    fn tool_card(
        &self,
        theme: &ResolvedTheme,
        call_id: &str,
        name: &str,
        state: &str,
        result: Option<&str>,
        duration_ms: Option<u64>,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let awaiting = state == "awaiting-approval";
        let approve_id = call_id.to_string();
        let deny_id = call_id.to_string();
        div()
            .flex()
            .flex_col()
            .gap(px(4.0))
            .p(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .font_family(theme.font_mono().primary_shared())
                            .child(name.to_string()),
                    )
                    .child(match state {
                        "succeeded" => Badge::new(state).ok(),
                        "denied" | "failed" => Badge::new(state).error(),
                        "awaiting-approval" => Badge::new(state).warn(),
                        _ => Badge::new(state).muted(),
                    })
                    .when_some(duration_ms, |this, duration| {
                        this.child(
                            div()
                                .text_xs()
                                .text_color(theme.muted())
                                .child(format!("{duration} ms")),
                        )
                    }),
            )
            .when_some(result.map(str::to_string), |this, result| {
                this.child(div().text_xs().text_color(theme.muted()).child(result))
            })
            .when(awaiting, |this| {
                this.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(theme.space(2))
                        .child(
                            Button::new("approve-tool")
                                .label(self.t("chat.approve", "Approve"))
                                .primary()
                                .small()
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.decide_tool(&approve_id, true, cx);
                                })),
                        )
                        .child(
                            Button::new("deny-tool")
                                .label(self.t("chat.deny", "Deny"))
                                .ghost()
                                .small()
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.decide_tool(&deny_id, false, cx);
                                })),
                        ),
                )
            })
            .into_any_element()
    }

    fn artifact_part(
        &self,
        theme: &ResolvedTheme,
        artifact_id: &str,
        title: &str,
        version: u64,
    ) -> AnyElement {
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(theme.space(2))
            .p(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(title.to_string()),
                    )
                    .child(Badge::new(format!("v{version}")).muted()),
            )
            .child(
                div()
                    .text_xs()
                    .text_color(theme.muted())
                    .child(artifact_id.to_string()),
            )
            .into_any_element()
    }

    fn follow_ups(theme: &ResolvedTheme, suggestions: &[FollowUp]) -> AnyElement {
        div()
            .flex()
            .gap(theme.space(2))
            .children(suggestions.iter().map(|suggestion| {
                div()
                    .px(theme.space(2))
                    .py(px(2.0))
                    .rounded(theme.radius_pill())
                    .border_1()
                    .border_color(theme.border())
                    .text_xs()
                    .child(suggestion.label.clone())
            }))
            .into_any_element()
    }

    fn table(
        theme: &ResolvedTheme,
        caption: &str,
        columns: &[String],
        rows: &[Vec<String>],
    ) -> AnyElement {
        let mut table = div()
            .flex()
            .flex_col()
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .overflow_hidden()
            .child(
                div()
                    .px(theme.space(3))
                    .py(theme.space(2))
                    .bg(theme.bg())
                    .border_b_1()
                    .border_color(theme.border())
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(caption.to_string()),
            );
        let mut header = div()
            .flex()
            .gap(theme.space(3))
            .px(theme.space(3))
            .py(px(4.0));
        for column in columns {
            header = header.child(
                div()
                    .flex_1()
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child(column.clone()),
            );
        }
        table = table.child(header);
        for row in rows {
            let mut line = div()
                .flex()
                .gap(theme.space(3))
                .px(theme.space(3))
                .py(px(4.0))
                .border_t_1()
                .border_color(theme.border())
                .text_xs();
            for cell in row {
                line = line.child(div().flex_1().child(cell.clone()));
            }
            table = table.child(line);
        }
        table.into_any_element()
    }

    fn error_block(theme: &ResolvedTheme, message: &str, retryable: bool) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .p(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.danger())
            .text_color(theme.danger())
            .child(
                div()
                    .text_sm()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(if retryable {
                        "The run failed (retryable)"
                    } else {
                        "The run failed"
                    }),
            )
            .child(div().text_sm().child(message.to_string()))
            .into_any_element()
    }

    fn notice(theme: &ResolvedTheme, label: &str, detail: &str) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .p(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child(label.to_string()),
            )
            .child(div().text_sm().child(detail.to_string()))
            .into_any_element()
    }

    fn composer(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .p(theme.space(3))
            .border_t_1()
            .border_color(theme.border())
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(theme.space(2))
                    .p(theme.space(2))
                    .rounded(theme.radius_card())
                    .border_1()
                    .border_color(theme.border())
                    .bg(theme.surface())
                    .child(Textarea::new(&self.composer))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(theme.space(2))
                                    .text_xs()
                                    .text_color(theme.muted())
                                    .child(self.t("chat.composer.attach", "Attach"))
                                    .child("Thinking")
                                    .child("Tessera-1"),
                            )
                            .child(
                                Button::new("send")
                                    .label(self.t("chat.composer.send", "Send"))
                                    .primary()
                                    .small()
                                    .on_click(cx.listener(|this, _, window, cx| {
                                        this.send(window, cx);
                                    })),
                            ),
                    )
                    .child(
                        div()
                            .w_full()
                            .text_center()
                            .text_xs()
                            .text_color(theme.muted())
                            .child(self.t(
                                "chat.composer.disclaimer",
                                "AI can make mistakes. Check important results.",
                            )),
                    ),
            )
    }

    fn artifact_panel(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let artifact = self.state.latest_artifact().cloned();
        div()
            .flex()
            .flex_col()
            .w(px(330.0))
            .h_full()
            .border_l_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .px(theme.space(3))
                    .py(theme.space(2))
                    .border_b_1()
                    .border_color(theme.border())
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                div()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_sm()
                                    .child("Artifact"),
                            )
                            .child(Badge::new(
                                artifact
                                    .as_ref()
                                    .map(|artifact| format!("v{}", artifact.version))
                                    .unwrap_or_else(|| "none".to_string()),
                            )),
                    )
                    .child(
                        Button::new("artifact-preview")
                            .label(if self.browser.is_some() {
                                self.t("chat.artifact.code", "Code")
                            } else {
                                self.t("chat.artifact.preview", "Preview")
                            })
                            .ghost()
                            .small()
                            .on_click(cx.listener(|this, _, window, cx| {
                                if this.browser.is_some() {
                                    this.close_browser(cx);
                                } else {
                                    this.open_browser(window, cx);
                                }
                            })),
                    ),
            )
            .child(if let Some(browser) = &self.browser {
                self.browser_preview(theme, browser.clone(), cx)
            } else {
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_h(px(0.0))
                    .gap(theme.space(2))
                    .p(theme.space(3))
                    .children(match artifact {
                        Some(artifact) => vec![
                            div()
                                .text_xs()
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(theme.muted())
                                .child(artifact.title.to_uppercase())
                                .into_any_element(),
                            div()
                                .id("artifact-body")
                                .flex_1()
                                .min_h(px(0.0))
                                .overflow_y_scroll()
                                .p(theme.space(3))
                                .rounded(theme.radius_control())
                                .border_1()
                                .border_color(theme.border())
                                .bg(theme.bg())
                                .font_family(theme.font_mono().primary_shared())
                                .text_xs()
                                .child(artifact.content)
                                .into_any_element(),
                            Card::new()
                                .child(div().text_xs().text_color(theme.muted()).child(self.t(
                                    "chat.artifact.conflict",
                                    "Optimistic version check: editing an old version is rejected.",
                                )))
                                .into_any_element(),
                        ],
                        None => vec![
                            div()
                                .text_sm()
                                .text_color(theme.muted())
                                .child(self.t(
                                    "chat.artifact.empty",
                                    "Artifacts the agent produces appear here, newest last.",
                                ))
                                .into_any_element(),
                        ],
                    })
                    .into_any_element()
            })
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .p(theme.space(3))
                    .border_t_1()
                    .border_color(theme.border())
                    .child(
                        Button::new("copy-artifact")
                            .label(self.t("chat.artifact.copy", "Copy"))
                            .small(),
                    )
                    .child(
                        Button::new("edit-artifact")
                            .label(self.t("chat.edit", "Edit"))
                            .ghost()
                            .small(),
                    )
                    .child(
                        Button::new("reference-artifact")
                            .label(self.t("chat.reference", "Reference"))
                            .ghost()
                            .small(),
                    ),
            )
    }
}

impl Render for ChatScene {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = ResolvedTheme::global(cx).clone();
        match self.layout {
            ChatLayout::Console => div()
                .flex()
                .flex_1()
                .min_h(px(0.0))
                .child(self.session_rail(&theme))
                .child(self.conversation(&theme, cx))
                .child(self.artifact_panel(&theme, cx))
                .into_any_element(),
            ChatLayout::Rail => div()
                .flex()
                .flex_col()
                .flex_1()
                .min_h(px(0.0))
                .w_full()
                .child(self.conversation(&theme, cx))
                .into_any_element(),
        }
    }
}
