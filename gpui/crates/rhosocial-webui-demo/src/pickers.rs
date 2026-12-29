// gpui/crates/rhosocial-webui-demo/src/pickers.rs
//
// The four axis pickers of the demo shell. Each trigger is one button with a
// caret; each menu entry shows what the option actually looks like: theme
// swatches and a sample chip, the font's own face, the language's native name.

use gpui_kit::component::Sizable;
use gpui_kit::component::Theme;
use gpui_kit::component::button::Button;
use gpui_kit::component::menu::{DropdownMenu, PopupMenu, PopupMenuItem};
use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, App, Entity, FontWeight, Hsla, Pixels, SharedString, Styled, div, px};

use crate::app::WebuiDemo;

/// Which axis a picker controls.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PickerAction {
    Theme,
    Scheme,
    Font,
    Language,
}

/// What one menu entry previews.
#[derive(Clone)]
pub enum PickerPreview {
    None,
    Theme(ThemePreview),
    Font(SharedString),
    Language { native: String, id: String },
}

/// The colours and shape of one theme, for its menu entry.
#[derive(Clone)]
pub struct ThemePreview {
    pub background: Hsla,
    pub surface: Hsla,
    pub border: Hsla,
    pub text: Hsla,
    pub accent: Hsla,
    pub radius: Pixels,
}

/// One entry of a picker menu.
#[derive(Clone)]
pub struct PickerOption {
    id: String,
    label: String,
    disabled: bool,
    checked: bool,
    preview: PickerPreview,
}

impl PickerOption {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            disabled: false,
            checked: false,
            preview: PickerPreview::None,
        }
    }

    pub fn checked(mut self, checked: bool) -> Self {
        self.checked = checked;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn preview(mut self, preview: PickerPreview) -> Self {
        self.preview = preview;
        self
    }
}

/// Builds one picker trigger and its menu.
pub struct Picker;

impl Picker {
    pub fn trigger(
        id: &'static str,
        title: &str,
        selected: &str,
        options: Vec<PickerOption>,
        action: PickerAction,
        entity: Entity<WebuiDemo>,
    ) -> impl IntoElement {
        Button::new(id)
            .label(format!("{title}: {selected}"))
            .small()
            .dropdown_caret(true)
            .dropdown_menu(move |menu, _, _| {
                Picker::menu(menu, options.clone(), action, entity.clone())
            })
    }

    fn menu(
        mut menu: PopupMenu,
        options: Vec<PickerOption>,
        action: PickerAction,
        entity: Entity<WebuiDemo>,
    ) -> PopupMenu {
        for option in options {
            let value = option.id.clone();
            let label = option.label.clone();
            let preview = option.preview.clone();
            let entity = entity.clone();
            let item = PopupMenuItem::element(move |_, cx| Picker::preview(&preview, &label, cx))
                .disabled(option.disabled)
                .checked(option.checked)
                .on_click(move |_, _, cx| {
                    entity.update(cx, |this, cx| {
                        this.apply_picker(action, &value, cx);
                    });
                });
            menu = menu.item(item);
        }
        menu
    }

    fn preview(preview: &PickerPreview, label: &str, cx: &App) -> AnyElement {
        let muted = Theme::global(cx).muted_foreground;
        match preview {
            PickerPreview::None => div().child(label.to_string()).into_any_element(),
            PickerPreview::Theme(theme) => div()
                .flex()
                .items_center()
                .gap(px(8.0))
                .child(
                    div().flex().gap(px(3.0)).children(
                        [
                            theme.background,
                            theme.surface,
                            theme.border,
                            theme.text,
                            theme.accent,
                        ]
                        .map(|color| {
                            div()
                                .size(px(10.0))
                                .rounded(px(2.0))
                                .bg(color)
                                .border_1()
                                .border_color(color)
                        }),
                    ),
                )
                .child(
                    div()
                        .text_sm()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(label.to_string()),
                )
                .child(
                    div()
                        .ml_auto()
                        .px(px(6.0))
                        .py(px(1.0))
                        .border_1()
                        .border_color(theme.border)
                        .rounded(theme.radius)
                        .bg(theme.background)
                        .text_color(theme.text)
                        .text_xs()
                        .child("Aa"),
                )
                .into_any_element(),
            PickerPreview::Font(family) => div()
                .flex()
                .items_center()
                .gap(px(8.0))
                .child(
                    div()
                        .font_family(family.clone())
                        .text_sm()
                        .child(label.to_string()),
                )
                .child(
                    div()
                        .ml_auto()
                        .font_family(family.clone())
                        .text_xs()
                        .text_color(muted)
                        .child("Aa 字"),
                )
                .into_any_element(),
            PickerPreview::Language { native, id } => div()
                .flex()
                .items_center()
                .justify_between()
                .gap(px(12.0))
                .child(div().text_sm().child(native.clone()))
                .child(div().text_xs().text_color(muted).child(id.clone()))
                .into_any_element(),
        }
    }
}
