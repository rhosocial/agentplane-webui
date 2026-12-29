// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/inspector.rs
//
// Small shared pieces of the copilot work surfaces: section stacks, property
// rows, faux fields and chip rows.

use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, FontWeight, IntoElement, Styled, div, px};
use rhosocial_webui_gpui::theme::ResolvedTheme;

/// Builders shared by the five copilot surfaces.
pub struct Inspector;

impl Inspector {
    /// A bordered, padded column.
    pub fn column(theme: &ResolvedTheme) -> gpui_kit::Div {
        div()
            .flex()
            .flex_col()
            .gap(theme.space(3))
            .p(theme.space(3))
            .bg(theme.surface())
            .h_full()
    }

    /// A titled card of children.
    pub fn section(theme: &ResolvedTheme, title: &str) -> gpui_kit::Div {
        let card = div()
            .flex()
            .flex_col()
            .gap(theme.space(2))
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
                    .child(title.to_string()),
            );
        card
    }

    /// A label/value line.
    pub fn row(theme: &ResolvedTheme, label: &str, value: &str) -> AnyElement {
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(theme.space(2))
            .text_sm()
            .child(div().text_color(theme.muted()).child(label.to_string()))
            .child(div().child(value.to_string()))
            .into_any_element()
    }

    /// A label over a boxed value, like a form control.
    pub fn field(theme: &ResolvedTheme, label: &str, value: &str) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .child(
                div()
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(label.to_string()),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .h(px(30.0))
                    .px(theme.space(2))
                    .rounded(theme.radius_control())
                    .border_1()
                    .border_color(theme.border())
                    .bg(theme.bg())
                    .text_sm()
                    .child(value.to_string()),
            )
            .into_any_element()
    }

    /// A muted label followed by a row of small chips.
    pub fn chips(theme: &ResolvedTheme, labels: &[&str], active: Option<usize>) -> AnyElement {
        let mut row = div().flex().items_center().gap(px(4.0)).flex_wrap();
        for (index, label) in labels.iter().enumerate() {
            let selected = active == Some(index);
            row = row.child(
                div()
                    .px(theme.space(2))
                    .py(px(1.0))
                    .rounded(theme.radius_pill())
                    .border_1()
                    .border_color(if selected {
                        theme.accent()
                    } else {
                        theme.border()
                    })
                    .bg(if selected { theme.accent() } else { theme.bg() })
                    .text_color(if selected {
                        theme.on_accent()
                    } else {
                        theme.text()
                    })
                    .text_xs()
                    .child((*label).to_string()),
            );
        }
        row.into_any_element()
    }

    /// A divider line.
    pub fn divider(theme: &ResolvedTheme) -> impl IntoElement {
        div().h(px(1.0)).w_full().bg(theme.border())
    }
}
