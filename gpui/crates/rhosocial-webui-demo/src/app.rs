// gpui/crates/rhosocial-webui-demo/src/app.rs
//
// The demo application view: a native counterpart of demo/index.html plus the
// chat demos, with the design system's four selectable axes (theme, scheme,
// font, language) wired to GPUI Kit pickers.

use gpui_kit::base::{LayoutDirection, LogicalStyledExt as _};
use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, Entity, FontWeight, Window, div, px};
use rhosocial_webui_gpui::{
    ColorScheme, FontRegistry, I18n, ResolvedTheme, SchemeChoice, ThemeRegistry, ThemeSelection,
};

use crate::locales::Locales;
use crate::pickers::{Picker, PickerAction, PickerOption, PickerPreview, ThemePreview};
use crate::scenes::chat::ChatScene;
use crate::scenes::copilot::CopilotScene;
use crate::scenes::gallery::{GalleryScene, GalleryTab};

/// Top-level demo scenes, mirroring the separate HTML entry pages.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scene {
    Gallery,
    Chat,
    Copilot,
}

impl Scene {
    pub const ALL: [Scene; 3] = [Scene::Gallery, Scene::Chat, Scene::Copilot];

    pub fn label(self) -> &'static str {
        match self {
            Scene::Gallery => "Gallery",
            Scene::Chat => "Chat console",
            Scene::Copilot => "Copilot",
        }
    }

    pub fn message_key(self) -> Option<&'static str> {
        match self {
            Scene::Gallery => None,
            Scene::Chat => Some("tab.chat"),
            Scene::Copilot => None,
        }
    }
}

/// The demo root view.
pub struct WebuiDemo {
    themes: ThemeRegistry,
    fonts: FontRegistry,
    i18n: I18n,
    selection: ThemeSelection,
    scene: Scene,
    gallery_tab: GalleryTab,
    chat: Entity<ChatScene>,
    copilot: Entity<CopilotScene>,
    theme_previews: Vec<(String, ThemePreview)>,
}

impl WebuiDemo {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let themes = ThemeRegistry::load();
        let fonts = FontRegistry::load(themes.base_light());
        let i18n = Locales::i18n();
        let selection = ThemeSelection::new();
        let system = ColorScheme::from_appearance(cx.window_appearance());
        selection.resolve(&themes, &fonts, system).install(cx);
        let chat = cx.new(|cx| ChatScene::new(window, cx, i18n.clone()));
        let copilot = cx.new(|cx| CopilotScene::new(window, cx, i18n.clone()));
        let theme_previews = WebuiDemo::build_theme_previews(&themes, &fonts);
        Self {
            themes,
            fonts,
            i18n,
            selection,
            scene: Scene::Gallery,
            gallery_tab: GalleryTab::Dashboard,
            chat,
            copilot,
            theme_previews,
        }
    }

    /// One menu preview per theme, resolved once: previews do not depend on
    /// the current selection.
    fn build_theme_previews(
        themes: &ThemeRegistry,
        fonts: &FontRegistry,
    ) -> Vec<(String, ThemePreview)> {
        let mut selection = ThemeSelection::new();
        selection.set_font("sans");
        themes
            .themes()
            .iter()
            .map(|definition| {
                selection.set_theme(definition.id());
                let resolved = selection.resolve(themes, fonts, ColorScheme::Light);
                (
                    definition.id().to_string(),
                    ThemePreview {
                        background: resolved.bg(),
                        surface: resolved.surface(),
                        border: resolved.border(),
                        text: resolved.text(),
                        accent: resolved.accent(),
                        radius: resolved.radius_control(),
                    },
                )
            })
            .collect()
    }

    fn refresh_theme(&mut self, cx: &mut Context<Self>) {
        let system = ColorScheme::from_appearance(cx.window_appearance());
        self.selection
            .resolve(&self.themes, &self.fonts, system)
            .install(cx);
        cx.notify();
    }

    pub(crate) fn apply_picker(
        &mut self,
        action: PickerAction,
        value: &str,
        cx: &mut Context<Self>,
    ) {
        match action {
            PickerAction::Theme => {
                self.selection.set_theme(value);
                self.refresh_theme(cx);
            }
            PickerAction::Scheme => {
                self.selection.set_scheme(SchemeChoice::from_id(value));
                self.refresh_theme(cx);
            }
            PickerAction::Font => {
                self.selection.set_font(value);
                self.refresh_theme(cx);
            }
            PickerAction::Language => {
                self.i18n.set_language(value);
                gpui_kit::component::set_locale(value);
                LayoutDirection::from_locale(value).set_global(cx);
                self.chat.update(cx, |chat, cx| {
                    chat.set_language(value);
                    cx.notify();
                });
                self.copilot.update(cx, |copilot, cx| {
                    copilot.set_language(value, cx);
                });
                cx.refresh_windows();
            }
        }
    }

    fn theme_label(&self, id: &str) -> String {
        self.i18n
            .t_or(&format!("theme.{id}"), self.themes.theme(id).name())
    }

    fn font_label(&self, id: &str) -> String {
        self.i18n.t_or(&format!("font.{id}"), id)
    }

    fn scheme_label(&self, choice: SchemeChoice) -> String {
        self.i18n
            .t_or(&format!("scheme.{}", choice.id()), choice.label())
    }

    fn theme_options(&self) -> Vec<PickerOption> {
        self.theme_previews
            .iter()
            .map(|(id, preview)| {
                PickerOption::new(id, self.theme_label(id))
                    .checked(self.selection.theme() == id)
                    .preview(PickerPreview::Theme(preview.clone()))
            })
            .collect()
    }

    fn scheme_options(&self) -> Vec<PickerOption> {
        let declared = self.themes.theme(self.selection.theme()).scheme();
        [SchemeChoice::Auto, SchemeChoice::Light, SchemeChoice::Dark]
            .into_iter()
            .map(|choice| {
                let disabled = match choice {
                    SchemeChoice::Light => declared == Some(ColorScheme::Dark),
                    SchemeChoice::Dark => declared == Some(ColorScheme::Light),
                    SchemeChoice::Auto => false,
                };
                PickerOption::new(choice.id(), self.scheme_label(choice))
                    .checked(self.selection.scheme() == choice)
                    .disabled(disabled)
            })
            .collect()
    }

    fn font_options(&self) -> Vec<PickerOption> {
        self.fonts
            .ids()
            .into_iter()
            .map(|id| {
                PickerOption::new(id, self.font_label(id))
                    .checked(self.selection.font() == id)
                    .preview(PickerPreview::Font(
                        self.fonts.pack(id).sans().primary_shared(),
                    ))
            })
            .collect()
    }

    fn language_options(&self) -> Vec<PickerOption> {
        Locales::languages()
            .into_iter()
            .map(|id| {
                let native = Locales::native_name(&id).to_string();
                PickerOption::new(&id, &native)
                    .checked(self.i18n.language() == id)
                    .preview(PickerPreview::Language {
                        native,
                        id: id.clone(),
                    })
            })
            .collect()
    }

    fn demo_bar(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let entity = cx.entity();
        let theme_title = self.i18n.t_or("demo.controls.theme", "Theme");
        let scheme_title = self.i18n.t_or("demo.controls.scheme", "Scheme");
        let font_title = self.i18n.t_or("demo.controls.font", "Font");
        let language_title = self.i18n.t_or("demo.controls.language", "Language");
        let language_label = Locales::native_name(self.i18n.language());
        div()
            .flex()
            .flex_row_dir(cx)
            .items_center()
            .justify_between()
            .gap(theme.space(4))
            .px(theme.space(4))
            .py(theme.space(2))
            .bg(theme.surface())
            .border_b_1()
            .border_color(theme.border())
            .child(
                div()
                    .flex()
                    .flex_row_dir(cx)
                    .items_center()
                    .gap(theme.space(4))
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .font_family(theme.font_display().primary_shared())
                            .child(self.i18n.t_or("demo.brand", "agentplane-webui")),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_row_dir(cx)
                            .items_center()
                            .gap(px(4.0))
                            .children(self.nav_buttons(theme, cx)),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_row_dir(cx)
                    .items_center()
                    .gap(theme.space(2))
                    .child(Picker::trigger(
                        "theme-picker",
                        &theme_title,
                        &self.theme_label(self.selection.theme()),
                        self.theme_options(),
                        PickerAction::Theme,
                        entity.clone(),
                    ))
                    .child(Picker::trigger(
                        "scheme-picker",
                        &scheme_title,
                        &self.scheme_label(self.selection.scheme()),
                        self.scheme_options(),
                        PickerAction::Scheme,
                        entity.clone(),
                    ))
                    .child(Picker::trigger(
                        "font-picker",
                        &font_title,
                        &self.font_label(self.selection.font()),
                        self.font_options(),
                        PickerAction::Font,
                        entity.clone(),
                    ))
                    .child(Picker::trigger(
                        "language-picker",
                        &language_title,
                        language_label,
                        self.language_options(),
                        PickerAction::Language,
                        entity,
                    )),
            )
    }

    fn nav_buttons(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let mut buttons = Vec::new();
        for scene in Scene::ALL {
            let entity = cx.entity();
            let selected = scene == self.scene;
            let hover_background = theme.bg();
            let label = scene
                .message_key()
                .map(|key| self.i18n.t_or(key, scene.label()))
                .unwrap_or_else(|| scene.label().to_string());
            buttons.push(
                div()
                    .id(scene.label())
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
                            if scene != Scene::Chat && this.scene == Scene::Chat {
                                this.chat.update(cx, |chat, cx| chat.close_browser(cx));
                            }
                            this.scene = scene;
                            cx.notify();
                        });
                    })
                    .child(label)
                    .into_any_element(),
            );
        }
        buttons
    }

    fn gallery_tabs(&self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> impl IntoElement {
        let mut items = Vec::new();
        for tab in GalleryTab::ALL {
            let entity = cx.entity();
            let selected = tab == self.gallery_tab;
            let hover_background = theme.bg();
            let label = self.i18n.t_or(tab.message_key(), tab.label());
            items.push(
                div()
                    .id(tab.label())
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
                            this.gallery_tab = tab;
                            cx.notify();
                        });
                    })
                    .child(label)
                    .into_any_element(),
            );
        }
        div()
            .flex()
            .flex_row_dir(cx)
            .items_center()
            .gap(px(4.0))
            .px(theme.space(4))
            .py(theme.space(2))
            .border_b_1()
            .border_color(theme.border())
            .children(items)
    }

    fn gallery(&mut self, theme: &ResolvedTheme, cx: &mut Context<Self>) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_h(px(0.0))
            .child(self.gallery_tabs(theme, cx))
            .child(GalleryScene::render(self.gallery_tab, theme, &self.i18n))
            .into_any_element()
    }
}

impl Render for WebuiDemo {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = ResolvedTheme::global(cx).clone();
        div()
            .flex()
            .flex_col()
            .size_full()
            .bg(theme.bg())
            .text_color(theme.text())
            .font_family(theme.font_sans().primary_shared())
            .child(self.demo_bar(&theme, cx))
            .child(match self.scene {
                Scene::Gallery => self.gallery(&theme, cx),
                Scene::Chat => div()
                    .flex_1()
                    .min_h(px(0.0))
                    .child(self.chat.clone())
                    .into_any_element(),
                Scene::Copilot => div()
                    .flex_1()
                    .min_h(px(0.0))
                    .child(self.copilot.clone())
                    .into_any_element(),
            })
    }
}
