// gpui/crates/rhosocial-webui-demo/src/scenes/gallery.rs
//
// Native counterpart of demo/index.html: the five scenario panels of the web
// design-system gallery, painted from the same tokens and reading the same
// message catalogues as the HTML pages.

use gpui_kit::component::Disableable;
use gpui_kit::component::Sizable;
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, FontWeight, Pixels, div, px, relative};
use rhosocial_webui_gpui::I18n;
use rhosocial_webui_gpui::components::{Badge, BadgeTone, Card, Stat};
use rhosocial_webui_gpui::theme::ResolvedTheme;

/// The gallery's scenario tabs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GalleryTab {
    Dashboard,
    Forms,
    Marketing,
    States,
    Components,
}

impl GalleryTab {
    pub const ALL: [GalleryTab; 5] = [
        GalleryTab::Dashboard,
        GalleryTab::Forms,
        GalleryTab::Marketing,
        GalleryTab::States,
        GalleryTab::Components,
    ];

    pub fn label(self) -> &'static str {
        match self {
            GalleryTab::Dashboard => "Dashboard",
            GalleryTab::Forms => "Forms",
            GalleryTab::Marketing => "Marketing",
            GalleryTab::States => "States",
            GalleryTab::Components => "Components",
        }
    }

    /// The message catalogue key for the tab, matching demo/index.html.
    pub fn message_key(self) -> &'static str {
        match self {
            GalleryTab::Dashboard => "tab.dashboard",
            GalleryTab::Forms => "tab.forms",
            GalleryTab::Marketing => "tab.marketing",
            GalleryTab::States => "tab.states",
            GalleryTab::Components => "tab.components",
        }
    }
}

/// Stateless renderer for one gallery panel.
pub struct GalleryScene;

impl GalleryScene {
    pub fn render(tab: GalleryTab, theme: &ResolvedTheme, i18n: &I18n) -> AnyElement {
        let panel = match tab {
            GalleryTab::Dashboard => Self::dashboard(theme, i18n),
            GalleryTab::Forms => Self::forms(theme, i18n),
            GalleryTab::Marketing => Self::marketing(theme, i18n),
            GalleryTab::States => Self::states(theme, i18n),
            GalleryTab::Components => Self::components(theme, i18n),
        };
        div()
            .id("gallery-scroll")
            .flex_1()
            .min_h(px(0.0))
            .overflow_y_scroll()
            .child(
                div()
                    .w_full()
                    .max_w(px(1216.0))
                    .mx_auto()
                    .p(theme.space(6))
                    .flex()
                    .flex_col()
                    .gap(theme.space(5))
                    .child(panel),
            )
            .into_any_element()
    }

    // ---- shared pieces ----------------------------------------------------

    fn t(i18n: &I18n, key: &str, fallback: &str) -> String {
        i18n.t_or(key, fallback)
    }

    fn stack(theme: &ResolvedTheme) -> gpui_kit::Div {
        div().flex().flex_col().gap(theme.space(4)).w_full()
    }

    fn heading(theme: &ResolvedTheme, eyebrow: &str, title: &str) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .child(
                div()
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.accent())
                    .child(eyebrow.to_string()),
            )
            .child(
                div()
                    .text_size(px(24.0))
                    .font_weight(FontWeight::BOLD)
                    .font_family(theme.font_display().primary_shared())
                    .child(title.to_string()),
            )
    }

    fn cell(width: Pixels, content: impl IntoElement) -> AnyElement {
        div().w(width).child(content).into_any_element()
    }

    fn wide_cell(content: impl IntoElement) -> AnyElement {
        div().flex_1().min_w_0().child(content).into_any_element()
    }

    fn table_row(
        theme: &ResolvedTheme,
        header: bool,
        last: bool,
        cells: Vec<AnyElement>,
    ) -> impl IntoElement {
        let mut row = div()
            .flex()
            .items_center()
            .gap(theme.space(3))
            .px(theme.space(4))
            .py(theme.space(3))
            .text_sm()
            .text_color(theme.text())
            .font_family(theme.font_sans().primary_shared());
        if !last {
            row = row.border_b_1().border_color(theme.border());
        }
        if header {
            row = row
                .text_xs()
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(theme.muted());
        }
        row.children(cells)
    }

    fn faux_select(theme: &ResolvedTheme, label: &str) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .gap(theme.space(2))
            .h(px(32.0))
            .px(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.bg())
            .text_sm()
            .text_color(theme.text())
            .child(label.to_string())
            .child(div().text_color(theme.muted()).child("▾"))
    }

    fn faux_input(theme: &ResolvedTheme, placeholder: &str) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .h(px(32.0))
            .px(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.bg())
            .text_sm()
            .text_color(theme.muted())
            .child(placeholder.to_string())
    }

    // ---- dashboard --------------------------------------------------------

    fn dashboard(theme: &ResolvedTheme, i18n: &I18n) -> AnyElement {
        Self::stack(theme)
            .child(Self::app_topbar(theme, i18n))
            .child(Self::heading(
                theme,
                "Scenario 01",
                &Self::t(i18n, "dashboard.title", "Dashboard"),
            ))
            .child(Self::stat_grid(theme, i18n))
            .child(Self::executions_card(theme, i18n))
            .into_any_element()
    }

    fn app_topbar(theme: &ResolvedTheme, i18n: &I18n) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .justify_between()
            .px(theme.space(4))
            .py(theme.space(3))
            .bg(theme.surface())
            .border_1()
            .border_color(theme.border())
            .rounded(theme.radius_card())
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(6))
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .child("LLM Center".to_string()),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(4))
                            .text_sm()
                            .child(
                                div()
                                    .text_color(theme.accent())
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(Self::t(i18n, "dashboard.nav.overview", "Overview")),
                            )
                            .child(div().text_color(theme.muted()).child(Self::t(
                                i18n,
                                "dashboard.nav.playground",
                                "Playground",
                            )))
                            .child(div().text_color(theme.muted()).child(Self::t(
                                i18n,
                                "dashboard.nav.executions",
                                "Executions",
                            )))
                            .child(div().text_color(theme.muted()).child(Self::t(
                                i18n,
                                "dashboard.nav.admin",
                                "Admin",
                            ))),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(3))
                    .child(Badge::new(Self::t(i18n, "dashboard.ready", "Ready")).ok())
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_center()
                            .size(px(28.0))
                            .rounded(theme.radius_pill())
                            .bg(theme.accent())
                            .text_color(theme.on_accent())
                            .text_xs()
                            .font_weight(FontWeight::BOLD)
                            .child("RS"),
                    ),
            )
    }

    fn stat_grid(theme: &ResolvedTheme, i18n: &I18n) -> impl IntoElement {
        let stats: [(&str, &str, &str, &str); 4] = [
            ("stat.requests", "Requests", "12,480", ""),
            ("stat.failureRate", "Failure rate", "0.8%", ""),
            ("stat.p95", "p95 latency", "412 ms", ""),
            ("stat.cost", "Cost", "$12.40", ""),
        ];
        let mut row = div().flex().gap(theme.space(3)).w_full();
        for (key, fallback, value, _) in stats {
            row = row.child(
                div()
                    .flex_1()
                    .child(Stat::new(Self::t(i18n, key, fallback), value)),
            );
        }
        row
    }

    fn executions_card(theme: &ResolvedTheme, i18n: &I18n) -> impl IntoElement {
        Card::new()
            .unpadded()
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(theme.space(4))
                    .p(theme.space(4))
                    .border_b_1()
                    .border_color(theme.border())
                    .child(
                        div()
                            .text_size(px(16.0))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(Self::t(i18n, "dashboard.executions", "Executions")),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(Self::faux_select(
                                theme,
                                &Self::t(i18n, "filter.allStatus", "All statuses"),
                            ))
                            .child(Self::faux_input(
                                theme,
                                &Self::t(i18n, "filter.searchSubject", "Search subject"),
                            ))
                            .child(
                                Button::new("apply-filter")
                                    .label(Self::t(i18n, "filter.apply", "Filter"))
                                    .small(),
                            ),
                    ),
            )
            .child(Self::table_row(
                theme,
                true,
                false,
                vec![
                    Self::cell(px(70.0), Self::t(i18n, "table.id", "ID")),
                    Self::wide_cell(Self::t(i18n, "table.subject", "Subject")),
                    Self::cell(px(110.0), Self::t(i18n, "table.status", "Status")),
                    Self::cell(px(50.0), Self::t(i18n, "table.rows", "Rows")),
                    Self::cell(px(80.0), Self::t(i18n, "table.latency", "Latency")),
                ],
            ))
            .child(Self::table_row(
                theme,
                false,
                false,
                vec![
                    Self::cell(px(70.0), "#1042"),
                    Self::wide_cell("user-1"),
                    Self::cell(px(110.0), Badge::new("succeeded").ok()),
                    Self::cell(px(50.0), "1"),
                    Self::cell(px(80.0), "210 ms"),
                ],
            ))
            .child(Self::table_row(
                theme,
                false,
                false,
                vec![
                    Self::cell(px(70.0), "#1041"),
                    Self::wide_cell("service-billing"),
                    Self::cell(px(110.0), Badge::new("rate_limited").warn()),
                    Self::cell(px(50.0), "0"),
                    Self::cell(px(80.0), "88 ms"),
                ],
            ))
            .child(Self::table_row(
                theme,
                false,
                true,
                vec![
                    Self::cell(px(70.0), "#1040"),
                    Self::wide_cell("user-2"),
                    Self::cell(px(110.0), Badge::new("failed").error()),
                    Self::cell(px(50.0), "0"),
                    Self::cell(px(80.0), "1.2 s"),
                ],
            ))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .p(theme.space(3))
                    .child(
                        Button::new("previous-page")
                            .label(Self::t(i18n, "pagination.previous", "Previous"))
                            .ghost()
                            .small(),
                    )
                    .child(div().text_xs().text_color(theme.muted()).child(
                        Self::t(i18n, "pagination.page", "Page {page}").replace("{page}", "1")
                            + " / 4",
                    ))
                    .child(
                        Button::new("next-page")
                            .label(Self::t(i18n, "pagination.next", "Next"))
                            .ghost()
                            .small(),
                    ),
            )
    }

    // ---- forms ------------------------------------------------------------

    fn forms(theme: &ResolvedTheme, i18n: &I18n) -> AnyElement {
        Self::stack(theme)
            .child(Self::heading(
                theme,
                "Scenario 02",
                &Self::t(i18n, "forms.title", "Forms & validation"),
            ))
            .child(Self::alert(
                theme,
                BadgeTone::Error,
                &Self::t(i18n, "forms.errorTitle", "Two fields need attention"),
                &Self::t(
                    i18n,
                    "forms.passwordHint",
                    "Fix the marked fields before saving.",
                ),
            ))
            .child(
                Card::new()
                    .child(
                        div()
                            .flex()
                            .gap(theme.space(3))
                            .child(Self::field(
                                theme,
                                &Self::t(i18n, "forms.name", "Name"),
                                "",
                                Some(&Self::t(i18n, "forms.error.name", "Name is required.")),
                                None,
                            ))
                            .child(Self::field(
                                theme,
                                &Self::t(i18n, "forms.backend", "Backend"),
                                "PostgreSQL",
                                None,
                                None,
                            )),
                    )
                    .child(
                        div()
                            .flex()
                            .gap(theme.space(3))
                            .child(Self::field(
                                theme,
                                &Self::t(i18n, "forms.host", "Host"),
                                "postgres-19.n.rho.im",
                                None,
                                None,
                            ))
                            .child(Self::field(
                                theme,
                                &Self::t(i18n, "forms.port", "Port"),
                                "70000",
                                Some(&Self::t(
                                    i18n,
                                    "forms.error.port",
                                    "Port must be between 1 and 65535.",
                                )),
                                None,
                            )),
                    )
                    .child(Self::field(
                        theme,
                        &Self::t(i18n, "forms.password", "Password"),
                        "••••••••",
                        None,
                        Some(&Self::t(
                            i18n,
                            "forms.passwordHint",
                            "Stored encrypted; never shown again.",
                        )),
                    ))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(5))
                            .text_sm()
                            .child(Self::check(
                                theme,
                                &Self::t(i18n, "forms.readOnly", "Read only"),
                                true,
                            ))
                            .child(Self::check(
                                theme,
                                &Self::t(i18n, "forms.recordResults", "Record results"),
                                false,
                            ))
                            .child(Self::check(
                                theme,
                                &Self::t(i18n, "forms.selectAll", "Select all"),
                                false,
                            )),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                Button::new("save")
                                    .label(Self::t(i18n, "forms.save", "Save"))
                                    .primary(),
                            )
                            .child(
                                Button::new("cancel")
                                    .label(Self::t(i18n, "forms.cancel", "Cancel"))
                                    .ghost(),
                            )
                            .child(
                                Button::new("unavailable")
                                    .label(Self::t(i18n, "forms.unavailable", "Unavailable"))
                                    .disabled(true),
                            ),
                    ),
            )
            .into_any_element()
    }

    fn field(
        theme: &ResolvedTheme,
        label: &str,
        value: &str,
        error: Option<&str>,
        hint: Option<&str>,
    ) -> impl IntoElement {
        let invalid = error.is_some();
        div()
            .flex()
            .flex_col()
            .gap(px(4.0))
            .flex_1()
            .child(
                div()
                    .text_sm()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(label.to_string()),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .h(px(34.0))
                    .px(theme.space(2))
                    .rounded(theme.radius_control())
                    .border_1()
                    .border_color(if invalid {
                        theme.danger()
                    } else {
                        theme.border()
                    })
                    .bg(theme.bg())
                    .text_sm()
                    .text_color(if value.is_empty() {
                        theme.muted()
                    } else {
                        theme.text()
                    })
                    .child(value.to_string()),
            )
            .when_some(error, |this, error| {
                this.child(
                    div()
                        .text_xs()
                        .text_color(theme.danger())
                        .child(error.to_string()),
                )
            })
            .when_some(hint, |this, hint| {
                this.child(
                    div()
                        .text_xs()
                        .text_color(theme.muted())
                        .child(hint.to_string()),
                )
            })
    }

    fn check(theme: &ResolvedTheme, label: &str, checked: bool) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .gap(theme.space(2))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_center()
                    .size(px(16.0))
                    .rounded(theme.radius_sm())
                    .border_1()
                    .border_color(if checked {
                        theme.accent()
                    } else {
                        theme.border()
                    })
                    .bg(if checked { theme.accent() } else { theme.bg() })
                    .text_color(theme.on_accent())
                    .text_xs()
                    .child(if checked { "✓" } else { "" }),
            )
            .child(label.to_string())
    }

    // ---- marketing --------------------------------------------------------

    fn marketing(theme: &ResolvedTheme, i18n: &I18n) -> AnyElement {
        let ticker = [
            Self::t(i18n, "marketing.ticker.typed", "Type hints are fields"),
            Self::t(i18n, "marketing.ticker.parity", "Sync and async, one API"),
            Self::t(i18n, "marketing.ticker.backends", "10 backends"),
            Self::t(i18n, "marketing.ticker.stateless", "Zero global state"),
        ]
        .join("  ·  ");
        Self::stack(theme)
            .child(Self::heading(theme, "Scenario 03", "Marketing"))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_center()
                    .gap(theme.space(3))
                    .h(px(34.0))
                    .bg(theme.surface())
                    .border_1()
                    .border_color(theme.border())
                    .rounded(theme.radius_control())
                    .text_xs()
                    .text_color(theme.muted())
                    .child(ticker),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .items_center()
                    .gap(theme.space(3))
                    .py(theme.space(6))
                    .child(
                        div()
                            .text_xs()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(theme.accent())
                            .child(Self::t(i18n, "marketing.eyebrow", "// DESIGN SYSTEM")),
                    )
                    .child(
                        div()
                            .text_size(px(40.0))
                            .font_weight(Self::display_weight(theme))
                            .font_family(theme.font_display().primary_shared())
                            .text_color(theme.text())
                            .child(Self::t(
                                i18n,
                                "marketing.hero.title",
                                "One design system for every RhoSocial surface.",
                            )),
                    )
                    .child(
                        div()
                            .max_w(px(620.0))
                            .text_color(theme.muted())
                            .child(Self::t(
                                i18n,
                                "marketing.hero.lead",
                                "Tokens, base components, marketing and admin patterns, \
                                 loaded on demand.",
                            )),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                Button::new("get-started")
                                    .label(Self::t(i18n, "marketing.cta.start", "Get started"))
                                    .primary(),
                            )
                            .child(
                                Button::new("read-docs")
                                    .label(Self::t(i18n, "marketing.cta.docs", "Read the docs"))
                                    .ghost(),
                            ),
                    ),
            )
            .child(Self::pricing(theme, i18n))
            .child(
                Card::new()
                    .child(
                        div()
                            .text_size(px(18.0))
                            .font_family(theme.font_display().primary_shared())
                            .child(Self::t(
                                i18n,
                                "marketing.quote",
                                "“After the unification, the four apps finally share one look.”",
                            )),
                    )
                    .child(div().text_sm().text_color(theme.muted()).child(Self::t(
                        i18n,
                        "marketing.quote.author",
                        "Rho Social platform team",
                    ))),
            )
            .into_any_element()
    }

    fn pricing(theme: &ResolvedTheme, i18n: &I18n) -> impl IntoElement {
        let plans = [
            ("marketing.plan.dev", "Developer", "Free"),
            ("marketing.plan.team", "Team", "$24"),
            ("marketing.plan.enterprise", "Enterprise", "Talk to us"),
        ];
        let mut row = div().flex().gap(theme.space(3)).w_full();
        for (key, fallback, price) in plans {
            let name = Self::t(i18n, key, fallback);
            row = row.child(
                div().flex_1().child(
                    Card::new()
                        .child(
                            div()
                                .text_sm()
                                .font_weight(FontWeight::SEMIBOLD)
                                .child(name.clone()),
                        )
                        .child(
                            div()
                                .text_size(px(28.0))
                                .font_weight(FontWeight::BOLD)
                                .child(if price == "Talk to us" {
                                    Self::t(i18n, "marketing.contactUs", "Contact us")
                                } else {
                                    format!(
                                        "{price} {}",
                                        Self::t(i18n, "marketing.perMonth", "/ month")
                                    )
                                }),
                        )
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .gap(px(2.0))
                                .text_sm()
                                .text_color(theme.muted())
                                .child(Self::t(i18n, &format!("{key}.feature1"), "Runs locally"))
                                .child(Self::t(i18n, &format!("{key}.feature2"), "Shared tokens"))
                                .child(Self::t(i18n, &format!("{key}.feature3"), "Support")),
                        )
                        .child(
                            div().pt(theme.space(3)).child(
                                Button::new(format!("choose-{name}"))
                                    .label(Self::t(i18n, "marketing.choose", "Choose"))
                                    .small(),
                            ),
                        ),
                ),
            );
        }
        row
    }

    // ---- states -----------------------------------------------------------

    fn states(theme: &ResolvedTheme, i18n: &I18n) -> AnyElement {
        Self::stack(theme)
            .child(Self::heading(
                theme,
                "Scenario 04",
                &Self::t(i18n, "states.title", "States and feedback"),
            ))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .child(Badge::new("default"))
                    .child(Badge::new("ok").ok())
                    .child(Badge::new("warn").warn())
                    .child(Badge::new("error").error())
                    .child(Badge::new("muted").muted()),
            )
            .child(Self::alert(
                theme,
                BadgeTone::Neutral,
                "Info",
                &Self::t(i18n, "states.info", "Info: the job is queued."),
            ))
            .child(Self::alert(
                theme,
                BadgeTone::Ok,
                "Success",
                &Self::t(
                    i18n,
                    "states.success",
                    "Success: the configuration was saved.",
                ),
            ))
            .child(Self::alert(
                theme,
                BadgeTone::Warn,
                "Warning",
                &Self::t(
                    i18n,
                    "states.warning",
                    "Warning: the quota is almost exhausted.",
                ),
            ))
            .child(Self::alert(
                theme,
                BadgeTone::Error,
                "Error",
                &Self::t(
                    i18n,
                    "states.error",
                    "Error: the upstream is unavailable, try again later.",
                ),
            ))
            .child(
                div()
                    .flex()
                    .gap(theme.space(3))
                    .child(
                        div().flex_1().child(
                            Card::new().child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .items_center()
                                    .gap(theme.space(2))
                                    .py(theme.space(5))
                                    .child(div().text_size(px(28.0)).child("◇"))
                                    .child(div().text_sm().text_color(theme.muted()).child(
                                        Self::t(i18n, "states.empty", "No data sources yet."),
                                    ))
                                    .child(
                                        Button::new("empty-action")
                                            .label(Self::t(
                                                i18n,
                                                "states.register",
                                                "Register a data source",
                                            ))
                                            .small(),
                                    ),
                            ),
                        ),
                    )
                    .child(
                        div().flex_1().child(
                            Card::new().child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .gap(theme.space(2))
                                    .child(Self::skeleton(theme, 0.8))
                                    .child(Self::skeleton(theme, 0.55))
                                    .child(Self::skeleton(theme, 0.35))
                                    .child(
                                        div()
                                            .flex()
                                            .items_center()
                                            .gap(theme.space(2))
                                            .pt(theme.space(2))
                                            .text_sm()
                                            .text_color(theme.muted())
                                            .child(
                                                div()
                                                    .size(px(14.0))
                                                    .rounded(theme.radius_pill())
                                                    .border_1()
                                                    .border_color(theme.accent()),
                                            )
                                            .child(Self::t(i18n, "states.loading", "Loading")),
                                    ),
                            ),
                        ),
                    ),
            )
            .into_any_element()
    }

    fn skeleton(theme: &ResolvedTheme, width: f32) -> impl IntoElement {
        div()
            .h(px(12.0))
            .w(px(240.0 * width))
            .rounded(theme.radius_pill())
            .bg(theme.border())
    }

    fn alert(theme: &ResolvedTheme, tone: BadgeTone, title: &str, body: &str) -> impl IntoElement {
        let (foreground, background, border) = tone.colors(theme);
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .p(theme.space(3))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(border)
            .bg(background)
            .text_color(foreground)
            .child(
                div()
                    .text_sm()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(title.to_string()),
            )
            .child(div().text_sm().child(body.to_string()))
    }

    // ---- components -------------------------------------------------------

    fn components(theme: &ResolvedTheme, i18n: &I18n) -> AnyElement {
        Self::stack(theme)
            .child(Self::heading(
                theme,
                "Scenario 05",
                &Self::t(i18n, "components.title", "Components"),
            ))
            .child(
                Card::new()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(Self::t(i18n, "components.buttons.title", "Buttons")),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(
                                Button::new("primary")
                                    .label(Self::t(i18n, "components.buttons.primary", "Primary"))
                                    .primary(),
                            )
                            .child(Button::new("default").label(Self::t(
                                i18n,
                                "components.buttons.secondary",
                                "Default",
                            )))
                            .child(
                                Button::new("ghost")
                                    .label(Self::t(i18n, "components.buttons.ghost", "Ghost"))
                                    .ghost(),
                            )
                            .child(
                                Button::new("disabled")
                                    .label(Self::t(i18n, "components.buttons.disabled", "Disabled"))
                                    .disabled(true),
                            ),
                    ),
            )
            .child(
                Card::new()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(Self::t(i18n, "components.shortcut.label", "Keyboard")),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(Self::kbd(theme, "Enter"))
                            .child(Self::kbd(theme, "Shift+Enter"))
                            .child(Self::kbd(theme, "Ctrl+K"))
                            .child(
                                div()
                                    .text_sm()
                                    .text_color(theme.muted())
                                    .child("send · new line · command palette"),
                            ),
                    ),
            )
            .child(
                Card::new()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(Self::t(i18n, "components.progress.label", "Progress")),
                    )
                    .child(Self::progress(theme, 0.72))
                    .child(Self::progress(theme, 0.35)),
            )
            .child(
                Card::new()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(Self::t(i18n, "components.code.title", "Code")),
                    )
                    .child(
                        div()
                            .p(theme.space(3))
                            .rounded(theme.radius_control())
                            .bg(theme.bg())
                            .border_1()
                            .border_color(theme.border())
                            .font_family(theme.font_mono().primary_shared())
                            .text_sm()
                            .child("fn main() {\n    println!(\"Hello, GPUI\");\n}"),
                    ),
            )
            .child(
                Card::new()
                    .child(
                        div()
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child("Tags"),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(Badge::new("gpui"))
                            .child(Badge::new("rust"))
                            .child(Badge::new("design-system").muted())
                            .child(div().text_sm().text_color(theme.muted()).child("+ add tag")),
                    ),
            )
            .into_any_element()
    }

    fn kbd(theme: &ResolvedTheme, keys: &str) -> impl IntoElement {
        div()
            .px(theme.space(2))
            .py(px(2.0))
            .rounded(theme.radius_sm())
            .border_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .text_xs()
            .font_family(theme.font_mono().primary_shared())
            .child(keys.to_string())
    }

    fn progress(theme: &ResolvedTheme, value: f32) -> impl IntoElement {
        div()
            .h(px(8.0))
            .w_full()
            .rounded(theme.radius_pill())
            .bg(theme.border())
            .child(
                div()
                    .h_full()
                    .w(relative(value.clamp(0.0, 1.0)))
                    .rounded(theme.radius_pill())
                    .bg(theme.accent()),
            )
    }

    /// The display weight of the active font pack, so the marketing headline
    /// reads like the web page.
    fn display_weight(theme: &ResolvedTheme) -> FontWeight {
        theme
            .tokens()
            .get("font-display-weight")
            .and_then(|value| value.parse::<f32>().ok())
            .map(FontWeight)
            .unwrap_or(FontWeight::BOLD)
    }
}
