// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/article.rs
//
// Native counterpart of chat-copilot-article.html: outline, block document
// and inspector. Blocks are selectable, reorderable and removable; the
// inspector switches between block, metadata and history views.

use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, Context, FontWeight, Styled, div, px};
use rhosocial_webui_gpui::components::Badge;
use rhosocial_webui_gpui::theme::ResolvedTheme;

use super::CopilotScene;
use super::inspector::Inspector;

/// One document block.
#[derive(Clone)]
struct Block {
    kind: &'static str,
    text: String,
}

impl Block {
    fn new(kind: &'static str, text: &str) -> Self {
        Self {
            kind,
            text: text.to_string(),
        }
    }
}

/// The article work surface.
pub struct ArticleSurface {
    outline: Vec<&'static str>,
    blocks: Vec<Block>,
    selected: usize,
    tab: usize,
}

impl ArticleSurface {
    pub fn new() -> Self {
        Self {
            outline: vec!["Title", "Summary", "Architecture", "Tokens", "Rollout"],
            blocks: vec![
                Block::new("heading", "One design system, every surface"),
                Block::new(
                    "paragraph",
                    "The web package stays the source of truth: the native target embeds its tokens and resolves them at runtime.",
                ),
                Block::new(
                    "quote",
                    "Behaviour belongs to the foundation; presentation belongs to the application.",
                ),
                Block::new("heading", "Architecture"),
                Block::new("list", "gpui-base · behaviour and infrastructure"),
                Block::new("list", "gpui-component · polished controls"),
                Block::new(
                    "code",
                    "let resolved = selection.resolve(&themes, &fonts, scheme);",
                ),
                Block::new(
                    "paragraph",
                    "The article surface mirrors the demo's block editor: outline on the start side, document in the middle, inspector on the end side.",
                ),
            ],
            selected: 1,
            tab: 0,
        }
    }

    pub fn render(&mut self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> AnyElement {
        div()
            .flex()
            .h_full()
            .min_h(px(0.0))
            .child(self.outline(theme))
            .child(self.document(theme, cx))
            .child(self.inspector(theme, cx))
            .into_any_element()
    }

    fn outline(&self, theme: &ResolvedTheme) -> impl IntoElement {
        let mut column = div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .w(px(190.0))
            .h_full()
            .p(theme.space(3))
            .border_r_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .pb(theme.space(2))
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child("Outline"),
            );
        for entry in &self.outline {
            column = column.child(
                div()
                    .px(theme.space(2))
                    .py(px(3.0))
                    .rounded(theme.radius_control())
                    .text_sm()
                    .text_color(theme.muted())
                    .child((*entry).to_string()),
            );
        }
        column
    }

    fn document(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        div()
            .id("article-document")
            .flex()
            .flex_col()
            .gap(theme.space(2))
            .flex_1()
            .min_w(px(0.0))
            .h_full()
            .overflow_y_scroll()
            .p(theme.space(5))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(theme.space(2))
                    .w_full()
                    .max_w(px(720.0))
                    .mx_auto()
                    .child(
                        div()
                            .text_size(px(28.0))
                            .font_weight(FontWeight::BOLD)
                            .font_family(theme.font_display().primary_shared())
                            .child("One design system, every surface"),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(Badge::new("draft").warn())
                            .child(Badge::new("en").muted())
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(theme.muted())
                                    .child("saved 2 min ago · 1,284 words"),
                            ),
                    )
                    .children(self.blocks.iter().enumerate().map(|(index, block)| {
                        let entity = entity.clone();
                        let selected = index == self.selected;
                        div()
                            .id(("block", index))
                            .flex()
                            .flex_col()
                            .gap(px(2.0))
                            .p(theme.space(2))
                            .rounded(theme.radius_control())
                            .border_1()
                            .border_color(if selected {
                                theme.accent()
                            } else {
                                theme.surface()
                            })
                            .when(!selected, |this| {
                                this.hover(|style| style.bg(theme.surface()))
                            })
                            .cursor_pointer()
                            .on_click(move |_, _, cx| {
                                entity.update(cx, |this, cx| {
                                    this.article.selected = index;
                                    cx.notify();
                                });
                            })
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(theme.muted())
                                    .child(block.kind.to_uppercase()),
                            )
                            .child(Self::block_content(theme, block))
                            .when(selected, |this| this.child(self.block_toolbar(theme, cx)))
                    })),
            )
    }

    fn block_content(theme: &ResolvedTheme, block: &Block) -> AnyElement {
        match block.kind {
            "heading" => div()
                .text_size(px(20.0))
                .font_weight(FontWeight::BOLD)
                .font_family(theme.font_display().primary_shared())
                .child(block.text.clone())
                .into_any_element(),
            "quote" => div()
                .border_l_1()
                .border_color(theme.accent())
                .pl(theme.space(3))
                .text_color(theme.muted())
                .child(block.text.clone())
                .into_any_element(),
            "list" => div()
                .flex()
                .gap(theme.space(2))
                .child(div().text_color(theme.accent()).child("•"))
                .child(block.text.clone())
                .into_any_element(),
            "code" => div()
                .p(theme.space(2))
                .rounded(theme.radius_control())
                .bg(theme.bg())
                .border_1()
                .border_color(theme.border())
                .font_family(theme.font_mono().primary_shared())
                .text_xs()
                .child(block.text.clone())
                .into_any_element(),
            _ => div().child(block.text.clone()).into_any_element(),
        }
    }

    fn block_toolbar(
        &self,
        theme: &ResolvedTheme,
        cx: &mut Context<CopilotScene>,
    ) -> impl IntoElement {
        let entity = cx.entity();
        let mut row = div().flex().items_center().gap(px(4.0));
        for (label, action) in [("↑", 0u8), ("↓", 1), ("⧉", 2), ("✕", 3)] {
            let entity = entity.clone();
            row = row.child(
                div()
                    .id(("block-action", action as usize))
                    .px(theme.space(2))
                    .rounded(theme.radius_sm())
                    .border_1()
                    .border_color(theme.border())
                    .text_xs()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.article.block_action(action);
                            cx.notify();
                        });
                    })
                    .child(label),
            );
        }
        row
    }

    fn block_action(&mut self, action: u8) {
        match action {
            0 if self.selected > 0 => {
                self.blocks.swap(self.selected, self.selected - 1);
                self.selected -= 1;
            }
            1 if self.selected + 1 < self.blocks.len() => {
                self.blocks.swap(self.selected, self.selected + 1);
                self.selected += 1;
            }
            2 => {
                let duplicate = self.blocks[self.selected].clone();
                self.blocks.insert(self.selected + 1, duplicate);
            }
            3 if self.blocks.len() > 1 => {
                self.blocks.remove(self.selected);
                self.selected = self.selected.min(self.blocks.len() - 1);
            }
            _ => {}
        }
    }

    fn inspector(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let tabs = ["Inspector", "Meta", "History"];
        let mut tab_row = div().flex().items_center().gap(px(4.0));
        for (index, label) in tabs.iter().enumerate() {
            let entity = cx.entity();
            let active = index == self.tab;
            tab_row = tab_row.child(
                div()
                    .id(("article-tab", index))
                    .px(theme.space(2))
                    .py(px(2.0))
                    .rounded(theme.radius_control())
                    .when(active, |this| {
                        this.bg(theme.bg())
                            .border_1()
                            .border_color(theme.border())
                            .font_weight(FontWeight::SEMIBOLD)
                    })
                    .text_xs()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.article.tab = index;
                            cx.notify();
                        });
                    })
                    .child((*label).to_string()),
            );
        }
        let block = &self.blocks[self.selected];
        let body = match self.tab {
            0 => Inspector::column(theme)
                .child(
                    Inspector::section(theme, "Block")
                        .child(Inspector::row(theme, "Type", block.kind)),
                )
                .child(Inspector::field(theme, "Language", "en"))
                .child(Inspector::field(
                    theme,
                    "Words",
                    &format!("{}", block.text.split_whitespace().count()),
                ))
                .child(
                    Inspector::section(theme, "Assistant").child(Inspector::chips(
                        theme,
                        &["Rewrite", "Shorten", "Translate", "Discuss"],
                        None,
                    )),
                ),
            1 => Inspector::column(theme)
                .child(Inspector::field(theme, "Title", "One design system"))
                .child(Inspector::field(theme, "Slug", "one-design-system"))
                .child(Inspector::field(theme, "Language", "en"))
                .child(Inspector::field(theme, "Summary", "Native target notes"))
                .child(
                    Inspector::section(theme, "Publishing")
                        .child(Inspector::row(theme, "Status", "draft")),
                ),
            _ => Inspector::column(theme)
                .child(Inspector::section(theme, "History").child(Inspector::row(
                    theme,
                    "v12",
                    "current · 2 min ago",
                )))
                .child(Inspector::row(theme, "v11", "12 min ago"))
                .child(Inspector::row(theme, "v10", "1 h ago"))
                .child(Inspector::row(theme, "v9", "yesterday")),
        };
        div()
            .flex()
            .flex_col()
            .gap(theme.space(2))
            .w(px(240.0))
            .h_full()
            .border_l_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(div().p(theme.space(2)).child(tab_row))
            .child(
                div()
                    .id("article-inspector-scroll")
                    .flex_1()
                    .overflow_y_scroll()
                    .child(body),
            )
    }
}
