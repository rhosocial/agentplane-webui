// gpui/crates/rhosocial-webui-gpui/src/components/badge.rs
//
// Status badge of the design system: a small tinted label whose tone follows
// the semantic tokens (`ok`, `warn`, `danger`, `muted`).

use gpui_kit::{
    App, FontWeight, Hsla, IntoElement, ParentElement, RenderOnce, SharedString, Styled, Window,
    div, px,
};

use crate::theme::ResolvedTheme;

/// Semantic tone of a badge.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BadgeTone {
    #[default]
    Neutral,
    Ok,
    Warn,
    Error,
    Muted,
}

impl BadgeTone {
    /// Foreground, background and border for this tone in `theme`.
    pub fn colors(self, theme: &ResolvedTheme) -> (Hsla, Hsla, Hsla) {
        match self {
            BadgeTone::Neutral => (theme.text(), theme.surface(), theme.border()),
            BadgeTone::Muted => (theme.muted(), theme.surface(), theme.border()),
            BadgeTone::Ok => {
                let color = theme.ok();
                (color, Hsla { a: 0.12, ..color }, Hsla { a: 0.35, ..color })
            }
            BadgeTone::Warn => {
                let color = theme.warn();
                (color, Hsla { a: 0.12, ..color }, Hsla { a: 0.35, ..color })
            }
            BadgeTone::Error => {
                let color = theme.danger();
                (color, Hsla { a: 0.12, ..color }, Hsla { a: 0.35, ..color })
            }
        }
    }
}

/// A tinted status label.
#[derive(IntoElement)]
pub struct Badge {
    label: SharedString,
    tone: BadgeTone,
}

impl Badge {
    pub fn new(label: impl Into<SharedString>) -> Self {
        Self {
            label: label.into(),
            tone: BadgeTone::default(),
        }
    }

    pub fn tone(mut self, tone: BadgeTone) -> Self {
        self.tone = tone;
        self
    }

    pub fn ok(self) -> Self {
        self.tone(BadgeTone::Ok)
    }

    pub fn warn(self) -> Self {
        self.tone(BadgeTone::Warn)
    }

    pub fn error(self) -> Self {
        self.tone(BadgeTone::Error)
    }

    pub fn muted(self) -> Self {
        self.tone(BadgeTone::Muted)
    }
}

impl RenderOnce for Badge {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = ResolvedTheme::global(cx);
        let (foreground, background, border) = self.tone.colors(theme);
        div()
            .flex()
            .items_center()
            .h(px(20.0))
            .px(px(8.0))
            .rounded(theme.radius_pill())
            .border_1()
            .border_color(border)
            .bg(background)
            .text_color(foreground)
            .text_xs()
            .font_weight(FontWeight::SEMIBOLD)
            .font_family(theme.font_sans().primary_shared())
            .child(self.label)
    }
}
