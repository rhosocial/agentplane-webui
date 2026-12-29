// gpui/crates/rhosocial-webui-gpui/src/components/card.rs
//
// The surface primitive: a bordered panel on the theme's surface colour.

use gpui_kit::{
    AnyElement, App, IntoElement, ParentElement, RenderOnce, Styled, Window, div,
    prelude::FluentBuilder as _,
};

use crate::theme::ResolvedTheme;

/// A bordered content panel.
#[derive(Default, IntoElement)]
pub struct Card {
    children: Vec<AnyElement>,
    padded: bool,
}

impl Card {
    pub fn new() -> Self {
        Self {
            children: Vec::new(),
            padded: true,
        }
    }

    /// Remove the inner padding, for panels that manage their own edges
    /// (tables, lists, docks).
    pub fn unpadded(mut self) -> Self {
        self.padded = false;
        self
    }

    pub fn child(mut self, child: impl IntoElement) -> Self {
        self.children.push(child.into_any_element());
        self
    }
}

impl ParentElement for Card {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for Card {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = ResolvedTheme::global(cx);
        let card = div()
            .flex()
            .flex_col()
            .w_full()
            .bg(theme.surface())
            .border_1()
            .border_color(theme.border())
            .rounded(theme.radius_card())
            .shadow_sm()
            .when(self.padded, |this| this.p(theme.space(5)))
            .children(self.children);
        card
    }
}
