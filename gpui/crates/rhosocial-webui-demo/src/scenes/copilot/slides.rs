// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/slides.rs
//
// Native counterpart of chat-copilot-slides.html: a filmstrip, a 16:9 stage
// rendering the selected slide's layout, an inspector, and a present mode.

use gpui_kit::component::Sizable;
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, Context, FontWeight, Hsla, Styled, div, px};
use rhosocial_webui_gpui::components::Badge;
use rhosocial_webui_gpui::theme::ResolvedTheme;

use super::CopilotScene;
use super::inspector::Inspector;

/// The slide layouts the demo offers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SlideLayout {
    Title,
    TitleBullets,
    TwoColumn,
    Quote,
    Section,
}

impl SlideLayout {
    const ALL: [SlideLayout; 5] = [
        SlideLayout::Title,
        SlideLayout::TitleBullets,
        SlideLayout::TwoColumn,
        SlideLayout::Quote,
        SlideLayout::Section,
    ];

    fn label(self) -> &'static str {
        match self {
            SlideLayout::Title => "Title",
            SlideLayout::TitleBullets => "Bullets",
            SlideLayout::TwoColumn => "Two columns",
            SlideLayout::Quote => "Quote",
            SlideLayout::Section => "Section",
        }
    }
}

/// One slide.
struct Slide {
    layout: SlideLayout,
    title: &'static str,
    bullets: &'static [&'static str],
    notes: &'static str,
}

/// One deck theme: page, text and accent colours.
struct DeckTheme {
    name: &'static str,
    background: u32,
    foreground: u32,
    accent: u32,
}

const DECK_THEMES: [DeckTheme; 3] = [
    DeckTheme {
        name: "Paper",
        background: 0xf7f8fa,
        foreground: 0x1d2430,
        accent: 0x2f6fed,
    },
    DeckTheme {
        name: "Midnight",
        background: 0x12161d,
        foreground: 0xe7ecf3,
        accent: 0x7aa2ff,
    },
    DeckTheme {
        name: "Sumi",
        background: 0xf3efe6,
        foreground: 0x1e1914,
        accent: 0x9a6700,
    },
];

/// The slides work surface.
pub struct SlidesSurface {
    slides: Vec<Slide>,
    selected: usize,
    deck_theme: usize,
    presenting: bool,
}

impl SlidesSurface {
    pub fn new() -> Self {
        Self {
            slides: vec![
                Slide {
                    layout: SlideLayout::Title,
                    title: "One design system, every surface",
                    bullets: &["Native GPUI target", "Shared tokens"],
                    notes: "Open with the promise: one design system, two targets.",
                },
                Slide {
                    layout: SlideLayout::TitleBullets,
                    title: "What the native target reuses",
                    bullets: &[
                        "tokens.css as the single source of truth",
                        "38 themes and 30 font packs, parsed in Rust",
                        "24 language catalogues from the same JSON",
                    ],
                    notes: "Emphasize that no design data is copied.",
                },
                Slide {
                    layout: SlideLayout::TwoColumn,
                    title: "Where the platforms differ",
                    bullets: &[
                        "Web: CSS, DOM, browser chrome",
                        "Native: flexbox, GPUI components",
                        "Both: the same semantic tokens",
                        "Both: the same message catalogues",
                    ],
                    notes: "Keep the two columns balanced.",
                },
                Slide {
                    layout: SlideLayout::Quote,
                    title: "Behaviour belongs to the foundation; presentation to the application.",
                    bullets: &["GPUI Kit"],
                    notes: "This is the architectural principle.",
                },
                Slide {
                    layout: SlideLayout::Section,
                    title: "Next: the copilot surfaces",
                    bullets: &["NLQ · Article · CAD · Slides · 3D"],
                    notes: "Close by naming the five work surfaces.",
                },
            ],
            selected: 0,
            deck_theme: 0,
            presenting: false,
        }
    }

    pub fn render(&mut self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> AnyElement {
        if self.presenting {
            return self.present_view(theme, cx);
        }
        div()
            .flex()
            .h_full()
            .min_h(px(0.0))
            .child(self.filmstrip(theme, cx))
            .child(self.stage_column(theme, cx))
            .child(self.inspector(theme, cx))
            .into_any_element()
    }

    fn present_view(
        &mut self,
        theme: &ResolvedTheme,
        cx: &mut Context<CopilotScene>,
    ) -> AnyElement {
        let entity = cx.entity();
        let selected = self.selected;
        let total = self.slides.len();
        let stage = Self::stage(theme, &self.slides[selected], self.deck_theme, 1100.0);
        div()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(theme.space(3))
            .size_full()
            .bg(theme.bg())
            .child(stage)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .child(
                        Button::new("present-previous")
                            .label("Previous")
                            .small()
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.slides.selected = this.slides.selected.saturating_sub(1);
                                cx.notify();
                            })),
                    )
                    .child(div().text_xs().text_color(theme.muted()).child(format!(
                        "{} / {}",
                        selected + 1,
                        total
                    )))
                    .child(
                        Button::new("present-next")
                            .label("Next")
                            .small()
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.slides.selected =
                                    (this.slides.selected + 1).min(this.slides.slides.len() - 1);
                                cx.notify();
                            })),
                    )
                    .child(
                        Button::new("present-exit")
                            .label("Exit")
                            .ghost()
                            .small()
                            .on_click(move |_, _, cx| {
                                entity.update(cx, |this, cx| {
                                    this.slides.presenting = false;
                                    cx.notify();
                                });
                            }),
                    ),
            )
            .into_any_element()
    }

    fn filmstrip(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        let mut column = div()
            .flex()
            .flex_col()
            .gap(px(4.0))
            .w(px(160.0))
            .h_full()
            .p(theme.space(2))
            .border_r_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .pb(px(2.0))
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child("Slides"),
            );
        for (index, slide) in self.slides.iter().enumerate() {
            let entity = entity.clone();
            let selected = index == self.selected;
            column = column.child(
                div()
                    .id(("slide", index))
                    .flex()
                    .gap(px(4.0))
                    .p(px(2.0))
                    .rounded(theme.radius_control())
                    .border_1()
                    .border_color(if selected {
                        theme.accent()
                    } else {
                        theme.border()
                    })
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.slides.selected = index;
                            cx.notify();
                        });
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_center()
                            .w(px(34.0))
                            .h(px(20.0))
                            .rounded(px(2.0))
                            .bg(theme.bg())
                            .text_xs()
                            .text_color(theme.muted())
                            .child(format!("{}", index + 1)),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w(px(0.0))
                            .truncate()
                            .text_xs()
                            .child(slide.title.to_string()),
                    ),
            );
        }
        column
    }

    fn stage_column(
        &self,
        theme: &ResolvedTheme,
        cx: &mut Context<CopilotScene>,
    ) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .items_center()
            .gap(theme.space(3))
            .flex_1()
            .min_w(px(0.0))
            .h_full()
            .p(theme.space(4))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .w_full()
                    .max_w(px(760.0))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(div().font_weight(FontWeight::SEMIBOLD).child("Deck"))
                            .child(
                                Badge::new(format!("{}/{}", self.selected + 1, self.slides.len()))
                                    .muted(),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(Button::new("present").label("Present").small().on_click(
                                cx.listener(|this, _, _, cx| {
                                    this.slides.presenting = true;
                                    cx.notify();
                                }),
                            ))
                            .child(Button::new("export-deck").label("Export").ghost().small()),
                    ),
            )
            .child(div().w_full().max_w(px(760.0)).child(Self::stage(
                theme,
                &self.slides[self.selected],
                self.deck_theme,
                760.0,
            )))
            .child(
                div()
                    .w_full()
                    .max_w(px(760.0))
                    .p(theme.space(3))
                    .rounded(theme.radius_control())
                    .border_1()
                    .border_color(theme.border())
                    .bg(theme.surface())
                    .text_sm()
                    .text_color(theme.muted())
                    .child(format!("Notes · {}", self.slides[self.selected].notes)),
            )
    }

    fn stage(
        theme: &ResolvedTheme,
        slide: &Slide,
        deck_theme: usize,
        max_width: f32,
    ) -> impl IntoElement {
        let deck = &DECK_THEMES[deck_theme];
        let background = Hsla::from(gpui_kit::rgb(deck.background));
        let foreground = Hsla::from(gpui_kit::rgb(deck.foreground));
        let accent = Hsla::from(gpui_kit::rgb(deck.accent));
        let body = match slide.layout {
            SlideLayout::Title => div()
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .gap(px(8.0))
                .size_full()
                .child(
                    div()
                        .text_size(px(30.0))
                        .font_weight(FontWeight::BOLD)
                        .font_family(theme.font_display().primary_shared())
                        .text_center()
                        .child(slide.title.to_string()),
                )
                .child(
                    div()
                        .text_size(px(13.0))
                        .text_color(accent)
                        .child("RhoSocial WebUI · GPUI target"),
                )
                .into_any_element(),
            SlideLayout::TitleBullets => Self::slide_frame(
                slide.title,
                foreground,
                div()
                    .flex()
                    .flex_col()
                    .gap(px(5.0))
                    .children(slide.bullets.iter().map(|bullet| {
                        div()
                            .flex()
                            .gap(px(6.0))
                            .text_size(px(13.0))
                            .child(div().text_color(accent).child("•"))
                            .child((*bullet).to_string())
                    })),
            ),
            SlideLayout::TwoColumn => {
                let split = slide.bullets.len().div_ceil(2).max(1);
                let left: Vec<String> = slide
                    .bullets
                    .iter()
                    .take(split)
                    .map(|b| b.to_string())
                    .collect();
                let right: Vec<String> = slide
                    .bullets
                    .iter()
                    .skip(split)
                    .map(|b| b.to_string())
                    .collect();
                Self::slide_frame(
                    slide.title,
                    foreground,
                    div()
                        .flex()
                        .gap(px(16.0))
                        .children([left, right].map(|column| {
                            div().flex().flex_col().gap(px(4.0)).flex_1().children(
                                column
                                    .into_iter()
                                    .map(|bullet| div().text_size(px(12.0)).child(bullet)),
                            )
                        })),
                )
            }
            SlideLayout::Quote => div()
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .gap(px(8.0))
                .size_full()
                .child(
                    div()
                        .text_size(px(22.0))
                        .text_center()
                        .font_family(theme.font_display().primary_shared())
                        .child(format!("“{}”", slide.title)),
                )
                .child(
                    div()
                        .text_size(px(12.0))
                        .text_color(accent)
                        .child("GPUI Kit"),
                )
                .into_any_element(),
            SlideLayout::Section => div()
                .flex()
                .flex_col()
                .justify_center()
                .gap(px(4.0))
                .size_full()
                .child(
                    div()
                        .text_size(px(11.0))
                        .text_color(accent)
                        .child("SECTION"),
                )
                .child(
                    div()
                        .text_size(px(24.0))
                        .font_weight(FontWeight::BOLD)
                        .child(slide.title.to_string()),
                )
                .into_any_element(),
        };
        div()
            .w_full()
            .aspect_ratio(16.0 / 9.0)
            .max_w(px(max_width))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(background)
            .text_color(foreground)
            .p(px(20.0))
            .child(body)
    }

    fn slide_frame(title: &str, foreground: Hsla, body: impl IntoElement) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .gap(px(8.0))
            .size_full()
            .text_color(foreground)
            .child(
                div()
                    .text_size(px(20.0))
                    .font_weight(FontWeight::BOLD)
                    .child(title.to_string()),
            )
            .child(body)
            .into_any_element()
    }

    fn inspector(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        let layout = self.slides[self.selected].layout;
        let mut layout_chips = div().flex().items_center().gap(px(4.0)).flex_wrap();
        for candidate in SlideLayout::ALL {
            let entity = entity.clone();
            let active = candidate == layout;
            layout_chips = layout_chips.child(
                div()
                    .id(candidate.label())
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
                            this.slides.slides[this.slides.selected].layout = candidate;
                            cx.notify();
                        });
                    })
                    .child(candidate.label()),
            );
        }
        let mut theme_chips = div().flex().items_center().gap(px(4.0));
        for (index, deck) in DECK_THEMES.iter().enumerate() {
            let entity = entity.clone();
            let active = index == self.deck_theme;
            theme_chips = theme_chips.child(
                div()
                    .id(deck.name)
                    .px(theme.space(2))
                    .py(px(1.0))
                    .rounded(theme.radius_pill())
                    .border_1()
                    .border_color(if active {
                        theme.accent()
                    } else {
                        theme.border()
                    })
                    .text_xs()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.slides.deck_theme = index;
                            cx.notify();
                        });
                    })
                    .child(deck.name),
            );
        }
        Inspector::column(theme)
            .child(Inspector::section(theme, "Layout").child(layout_chips))
            .child(Inspector::section(theme, "Deck theme").child(theme_chips))
            .child(Inspector::section(theme, "Slide").child(Inspector::row(
                theme,
                "Direction",
                "auto (LTR)",
            )))
            .child(
                Inspector::section(theme, "Notes").child(
                    div()
                        .text_sm()
                        .text_color(theme.muted())
                        .child(self.slides[self.selected].notes.to_string()),
                ),
            )
    }
}
