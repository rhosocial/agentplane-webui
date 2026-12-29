// gpui/crates/rhosocial-webui-gpui/src/components/stat.rs
//
// The metric tile of dashboards: a muted label over a large numeric value.

use gpui_kit::{
    App, FontWeight, IntoElement, ParentElement, RenderOnce, SharedString, Styled, Window, div, px,
};

use crate::theme::ResolvedTheme;

/// One dashboard metric.
#[derive(IntoElement)]
pub struct Stat {
    label: SharedString,
    value: SharedString,
}

impl Stat {
    pub fn new(label: impl Into<SharedString>, value: impl Into<SharedString>) -> Self {
        Self {
            label: label.into(),
            value: value.into(),
        }
    }
}

impl RenderOnce for Stat {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = ResolvedTheme::global(cx);
        let font = theme.font_sans().primary_shared();
        let mono = theme.font_mono().primary_shared();
        div()
            .flex()
            .flex_col()
            .gap(px(4.0))
            .p(theme.space(4))
            .bg(theme.surface())
            .border_1()
            .border_color(theme.border())
            .rounded(theme.radius_card())
            .child(
                div()
                    .text_xs()
                    .text_color(theme.muted())
                    .font_family(font.clone())
                    .child(self.label),
            )
            .child(
                div()
                    .text_size(px(24.0))
                    .font_weight(FontWeight::BOLD)
                    .text_color(theme.text())
                    .font_family(mono)
                    .child(self.value),
            )
    }
}
