// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/mod.rs
//
// The Copilot family: five domain work surfaces beside one shared chat rail.
// Each surface mirrors a demo page (NLQ, article, CAD, slides, 3D) and owns
// its own fixture state; the shell owns which one is visible.

pub mod article;
pub mod cad;
pub mod inspector;
pub mod nlq;
pub mod slides;
pub mod three;

use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, Context, Entity, FontWeight, Render, Styled, Window, div, px};
use rhosocial_webui_gpui::I18n;
use rhosocial_webui_gpui::theme::ResolvedTheme;

use crate::scenes::chat::ChatScene;

use article::ArticleSurface;
use cad::CadSurface;
use nlq::NlqSurface;
use slides::SlidesSurface;
use three::ThreeSurface;

/// The five copilot domains of the demo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CopilotKind {
    Nlq,
    Article,
    Cad,
    Slides,
    Three,
}

impl CopilotKind {
    pub const ALL: [CopilotKind; 5] = [
        CopilotKind::Nlq,
        CopilotKind::Article,
        CopilotKind::Cad,
        CopilotKind::Slides,
        CopilotKind::Three,
    ];

    pub fn label(self) -> &'static str {
        match self {
            CopilotKind::Nlq => "NLQ",
            CopilotKind::Article => "Article",
            CopilotKind::Cad => "CAD",
            CopilotKind::Slides => "Slides",
            CopilotKind::Three => "3D",
        }
    }

    pub fn subject(self) -> &'static str {
        match self {
            CopilotKind::Nlq => "Query workspace",
            CopilotKind::Article => "Article editor",
            CopilotKind::Cad => "Floor plan",
            CopilotKind::Slides => "Deck editor",
            CopilotKind::Three => "Scene editor",
        }
    }
}

/// The copilot demo: one work surface plus the shared conversation rail.
pub struct CopilotScene {
    kind: CopilotKind,
    nlq: NlqSurface,
    article: ArticleSurface,
    cad: CadSurface,
    slides: SlidesSurface,
    three: ThreeSurface,
    chat: Entity<ChatScene>,
}

impl CopilotScene {
    pub fn new(window: &mut Window, cx: &mut Context<Self>, i18n: I18n) -> Self {
        let chat = cx.new(|cx| ChatScene::rail(window, cx, i18n));
        Self {
            kind: CopilotKind::Nlq,
            nlq: NlqSurface::new(),
            article: ArticleSurface::new(),
            cad: CadSurface::new(),
            slides: SlidesSurface::new(),
            three: ThreeSurface::new(),
            chat,
        }
    }

    pub fn set_language(&mut self, language: &str, cx: &mut Context<Self>) {
        self.chat.update(cx, |chat, cx| {
            chat.set_language(language);
            cx.notify();
        });
    }

    fn kind_tabs(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let mut tabs = Vec::new();
        for kind in CopilotKind::ALL {
            let entity = cx.entity();
            let selected = kind == self.kind;
            let hover_background = theme.bg();
            tabs.push(
                div()
                    .id(kind.label())
                    .flex()
                    .items_center()
                    .h(px(30.0))
                    .px(theme.space(3))
                    .rounded(theme.radius_control())
                    .when(selected, |this| {
                        this.bg(theme.bg())
                            .border_1()
                            .border_color(theme.border())
                            .font_weight(FontWeight::SEMIBOLD)
                    })
                    .when(!selected, |this| this.text_color(theme.muted()))
                    .cursor_pointer()
                    .hover(move |style| style.bg(hover_background))
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.kind = kind;
                            cx.notify();
                        });
                    })
                    .child(kind.label())
                    .into_any_element(),
            );
        }
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(4.0))
            .px(theme.space(4))
            .py(theme.space(2))
            .border_b_1()
            .border_color(theme.border())
            .child(div().flex().items_center().gap(px(4.0)).children(tabs))
            .child(
                div()
                    .text_xs()
                    .text_color(theme.muted())
                    .child(self.kind.subject()),
            )
    }

    fn surface(&mut self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> AnyElement {
        match self.kind {
            CopilotKind::Nlq => self.nlq.render(theme, cx),
            CopilotKind::Article => self.article.render(theme, cx),
            CopilotKind::Cad => self.cad.render(theme, cx),
            CopilotKind::Slides => self.slides.render(theme, cx),
            CopilotKind::Three => self.three.render(theme, cx),
        }
    }
}

impl Render for CopilotScene {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = ResolvedTheme::global(cx).clone();
        let surface = self.surface(&theme, cx);
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_h(px(0.0))
            .child(self.kind_tabs(&theme, cx))
            .child(
                div()
                    .flex()
                    .flex_1()
                    .min_h(px(0.0))
                    .child(div().flex_1().min_w(px(0.0)).h_full().child(surface))
                    .child(
                        div()
                            .w(px(340.0))
                            .h_full()
                            .border_l_1()
                            .border_color(theme.border())
                            .child(self.chat.clone()),
                    ),
            )
    }
}
