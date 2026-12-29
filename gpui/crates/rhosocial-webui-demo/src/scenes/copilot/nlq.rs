// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/nlq.rs
//
// Native counterpart of chat-copilot.html: the NLQ query workspace. Three
// fixture projects switch the connection, saved queries, result table and
// execution list; running the query pre-fills the shared chat rail.

use gpui_kit::component::Sizable;
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, FontWeight, Styled, div, px};
use rhosocial_webui_gpui::components::{Badge, Card};
use rhosocial_webui_gpui::theme::ResolvedTheme;

use super::CopilotScene;
use super::inspector::Inspector;

/// One fixture project of the NLQ demo.
struct NlqProject {
    name: &'static str,
    connection: &'static str,
    engine: &'static str,
    saved: &'static [&'static str],
    query: &'static str,
    results: &'static [(&'static str, &'static str, &'static str)],
    executions: &'static [(&'static str, &'static str, &'static str, &'static str)],
}

const PROJECTS: [NlqProject; 3] = [
    NlqProject {
        name: "analytics-prod",
        connection: "PostgreSQL · 19.2",
        engine: "nlq",
        saved: &["quarterly-failures", "provider-health"],
        query: "SELECT subject, status, count(*) FROM executions\nWHERE created_at > now() - interval '30 days'\nGROUP BY subject, status;",
        results: &[
            ("service-billing", "failed", "18"),
            ("user-2", "failed", "6"),
            ("user-1", "failed", "4"),
        ],
        executions: &[
            ("exec_1042", "succeeded", "3 rows", "412 ms"),
            ("exec_1039", "succeeded", "12 rows", "208 ms"),
            ("exec_1031", "failed", "0 rows", "1.2 s"),
        ],
    },
    NlqProject {
        name: "warehouse-eu",
        connection: "Snowflake · eu-central",
        engine: "nlq",
        saved: &["daily-orders", "refund-rate"],
        query: "SELECT region, count(*) AS orders\nFROM orders\nWHERE day = current_date - 1\nGROUP BY region;",
        results: &[
            ("eu-west", "succeeded", "1,204"),
            ("eu-north", "succeeded", "318"),
            ("eu-south", "succeeded", "97"),
        ],
        executions: &[
            ("exec_2110", "succeeded", "4 rows", "880 ms"),
            ("exec_2107", "succeeded", "4 rows", "910 ms"),
        ],
    },
    NlqProject {
        name: "support-sqlite",
        connection: "SQLite · local",
        engine: "nlq",
        saved: &["open-tickets"],
        query: "SELECT queue, priority, count(*)\nFROM tickets\nWHERE state = 'open'\nGROUP BY queue, priority;",
        results: &[
            ("billing", "high", "7"),
            ("billing", "normal", "21"),
            ("platform", "high", "3"),
        ],
        executions: &[("exec_3001", "succeeded", "3 rows", "18 ms")],
    },
];

/// The NLQ work surface and its selected project.
pub struct NlqSurface {
    project: usize,
}

impl NlqSurface {
    pub fn new() -> Self {
        Self { project: 0 }
    }

    fn project(&self) -> &NlqProject {
        &PROJECTS[self.project]
    }

    pub fn render(
        &mut self,
        theme: &ResolvedTheme,
        cx: &mut gpui_kit::Context<CopilotScene>,
    ) -> AnyElement {
        let entity = cx.entity();
        let selected = self.project;
        let mut chips = div().flex().items_center().gap(px(4.0));
        for (index, project) in PROJECTS.iter().enumerate() {
            let entity = entity.clone();
            let active = index == selected;
            chips = chips.child(
                div()
                    .id(project.name)
                    .px(theme.space(2))
                    .py(px(1.0))
                    .rounded(theme.radius_pill())
                    .border_1()
                    .border_color(if active {
                        theme.accent()
                    } else {
                        theme.border()
                    })
                    .bg(if active { theme.accent() } else { theme.bg() })
                    .text_color(if active {
                        theme.on_accent()
                    } else {
                        theme.text()
                    })
                    .text_xs()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.nlq.project = index;
                            cx.notify();
                        });
                    })
                    .child(project.name),
            );
        }

        let project = self.project();
        let workspace = div()
            .id("nlq-workspace")
            .flex()
            .flex_col()
            .gap(theme.space(3))
            .p(theme.space(4))
            .flex_1()
            .min_w(px(0.0))
            .overflow_y_scroll()
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .text_size(px(20.0))
                            .font_weight(FontWeight::BOLD)
                            .child("Query workspace"),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(Badge::new(project.connection).ok())
                            .child(Badge::new(project.engine).muted()),
                    ),
            )
            .child(chips)
            .child(
                Card::new()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child("Ask for data"),
                    )
                    .child(Inspector::field(theme, "Connection", project.connection))
                    .child(Inspector::field(
                        theme,
                        "Saved query",
                        project.saved.first().copied().unwrap_or("none"),
                    ))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(2.0))
                            .child(
                                div()
                                    .text_xs()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child("Generated SQL"),
                            )
                            .child(
                                div()
                                    .p(theme.space(2))
                                    .rounded(theme.radius_control())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.bg())
                                    .font_family(theme.font_mono().primary_shared())
                                    .text_xs()
                                    .child(project.query.to_string()),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                Button::new("run-query")
                                    .label("Run query")
                                    .primary()
                                    .small()
                                    .on_click(cx.listener(|this, _, window, cx| {
                                        let query = this.nlq.project().query.to_string();
                                        this.chat.update(cx, |chat, cx| {
                                            chat.prefill(&query, window, cx)
                                        });
                                    })),
                            )
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(theme.muted())
                                    .child("Runs through the shared chat rail"),
                            ),
                    ),
            )
            .child(Self::results(theme, project))
            .child(Self::executions(theme, project));
        workspace.into_any_element()
    }

    fn results(theme: &ResolvedTheme, project: &NlqProject) -> impl IntoElement {
        Card::new()
            .unpadded()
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
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child("Result"),
                    )
                    .child(Badge::new(format!("{} rows", project.results.len())).muted()),
            )
            .children(project.results.iter().enumerate().map(
                |(index, (subject, status, count))| {
                    div()
                        .flex()
                        .items_center()
                        .gap(theme.space(3))
                        .px(theme.space(3))
                        .py(theme.space(2))
                        .when(index + 1 < project.results.len(), |this| {
                            this.border_b_1().border_color(theme.border())
                        })
                        .text_sm()
                        .child(div().flex_1().child(subject.to_string()))
                        .child(Badge::new(*status).error())
                        .child(div().w(px(48.0)).text_right().child(count.to_string()))
                },
            ))
    }

    fn executions(theme: &ResolvedTheme, project: &NlqProject) -> impl IntoElement {
        Card::new()
            .unpadded()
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
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child("Executions"),
                    )
                    .child(
                        Button::new("export-csv")
                            .label("Export CSV")
                            .ghost()
                            .small(),
                    ),
            )
            .children(project.executions.iter().enumerate().map(
                |(index, (id, status, rows, latency))| {
                    div()
                        .flex()
                        .items_center()
                        .gap(theme.space(3))
                        .px(theme.space(3))
                        .py(theme.space(2))
                        .when(index + 1 < project.executions.len(), |this| {
                            this.border_b_1().border_color(theme.border())
                        })
                        .text_sm()
                        .child(
                            div()
                                .w(px(80.0))
                                .font_family(theme.font_mono().primary_shared())
                                .child(id.to_string()),
                        )
                        .child(Badge::new(*status).ok())
                        .child(
                            div()
                                .flex_1()
                                .text_color(theme.muted())
                                .child(rows.to_string()),
                        )
                        .child(div().text_color(theme.muted()).child(latency.to_string()))
                },
            ))
    }
}
