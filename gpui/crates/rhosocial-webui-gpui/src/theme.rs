// gpui/crates/rhosocial-webui-gpui/src/theme.rs
//
// Resolves the web design system's declarative theme into native values.
// A theme is a token overlay on the base tokens; a font pack is a second
// overlay on top of it, exactly like the ordered stylesheets of the web demo.
// The same resolution feeds both the custom RhoSocial components and the
// GPUI Kit component theme, so the two can never drift apart.

use gpui_kit::component::theme::{Theme, ThemeColor, ThemeMode};
use gpui_kit::{App, Global, Hsla, Pixels, Rgba, WindowAppearance, px};

use crate::fonts::{FontPack, FontRegistry, FontStack};
use crate::tokens::{CssColor, Stylesheet, TokenSet};

/// The web design system is authored against a 16px root font size.
pub const BASE_FONT_SIZE: f32 = 16.0;

/// What the user picked for the colour scheme.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SchemeChoice {
    #[default]
    Auto,
    Light,
    Dark,
}

impl SchemeChoice {
    pub fn resolve(self, system: ColorScheme) -> ColorScheme {
        match self {
            SchemeChoice::Auto => system,
            SchemeChoice::Light => ColorScheme::Light,
            SchemeChoice::Dark => ColorScheme::Dark,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            SchemeChoice::Auto => "Auto",
            SchemeChoice::Light => "Light",
            SchemeChoice::Dark => "Dark",
        }
    }

    /// Registry id, as used by the pickers and stored preferences.
    pub fn id(self) -> &'static str {
        match self {
            SchemeChoice::Auto => "auto",
            SchemeChoice::Light => "light",
            SchemeChoice::Dark => "dark",
        }
    }

    pub fn from_id(value: &str) -> Self {
        match value {
            "light" => SchemeChoice::Light,
            "dark" => SchemeChoice::Dark,
            _ => SchemeChoice::Auto,
        }
    }
}

/// The concrete light or dark scheme a theme is rendered in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorScheme {
    Light,
    Dark,
}

impl ColorScheme {
    pub fn from_appearance(appearance: WindowAppearance) -> Self {
        match appearance {
            WindowAppearance::Dark | WindowAppearance::VibrantDark => Self::Dark,
            WindowAppearance::Light | WindowAppearance::VibrantLight => Self::Light,
        }
    }

    pub fn is_dark(self) -> bool {
        self == Self::Dark
    }

    pub fn theme_mode(self) -> ThemeMode {
        match self {
            ColorScheme::Light => ThemeMode::Light,
            ColorScheme::Dark => ThemeMode::Dark,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ColorScheme::Light => "Light",
            ColorScheme::Dark => "Dark",
        }
    }
}

/// One theme: its registry id, display name, declared scheme (when it can
/// only render one) and token overlay.
#[derive(Clone, Debug)]
pub struct ThemeDefinition {
    id: String,
    name: String,
    scheme: Option<ColorScheme>,
    tokens: TokenSet,
}

impl ThemeDefinition {
    /// Parse one `themes/<id>.css` stylesheet.
    pub fn parse(id: &str, source: &str) -> Self {
        let sheet = Stylesheet::parse(source);
        let selector_fragment = format!("[data-theme=\"{id}\"]");
        let mut tokens = TokenSet::new();
        for rule in sheet.plain_rules_matching(&selector_fragment) {
            tokens.extend(rule.declarations());
        }
        let scheme = tokens.get("color-scheme").and_then(|value| {
            let lower = value.to_ascii_lowercase();
            if lower.contains("dark") && !lower.contains("light") {
                Some(ColorScheme::Dark)
            } else if lower.contains("light") && !lower.contains("dark") {
                Some(ColorScheme::Light)
            } else {
                None
            }
        });
        Self {
            id: id.to_string(),
            name: ThemeDefinition::display_name(id),
            scheme,
            tokens,
        }
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    /// The only scheme this theme can render, if it declares one.
    pub fn scheme(&self) -> Option<ColorScheme> {
        self.scheme
    }

    pub fn tokens(&self) -> &TokenSet {
        &self.tokens
    }

    fn display_name(id: &str) -> String {
        id.split('-')
            .map(|word| {
                let mut characters = word.chars();
                match characters.next() {
                    Some(first) => first.to_uppercase().chain(characters).collect(),
                    None => String::new(),
                }
            })
            .collect::<Vec<String>>()
            .join(" ")
    }
}

/// Every theme of the design system, plus the light and dark base tokens.
#[derive(Clone, Debug)]
pub struct ThemeRegistry {
    base_light: TokenSet,
    base_dark: TokenSet,
    themes: Vec<ThemeDefinition>,
}

impl ThemeRegistry {
    pub fn new(base_light: TokenSet, base_dark: TokenSet, themes: Vec<ThemeDefinition>) -> Self {
        Self {
            base_light,
            base_dark,
            themes,
        }
    }

    /// Build the registry from the embedded `tokens.css` and theme files.
    pub fn load() -> Self {
        let sheet = Stylesheet::parse(crate::generated::TOKENS_CSS);
        let mut base_light = TokenSet::new();
        for rule in sheet.plain_rules_matching(":root") {
            base_light.extend(rule.declarations());
        }
        let mut base_dark = base_light.clone();
        for rule in sheet.media_rules_matching(":root", "prefers-color-scheme: dark") {
            base_dark.extend(rule.declarations());
        }
        let themes = crate::generated::THEMES
            .iter()
            .map(|(id, source)| ThemeDefinition::parse(id, source))
            .collect();
        Self::new(base_light, base_dark, themes)
    }

    pub fn themes(&self) -> &[ThemeDefinition] {
        &self.themes
    }

    pub fn base_light(&self) -> &TokenSet {
        &self.base_light
    }

    pub fn base_dark(&self) -> &TokenSet {
        &self.base_dark
    }

    /// The theme with `id`, or the first theme when the id is unknown.
    pub fn theme(&self, id: &str) -> &ThemeDefinition {
        self.themes
            .iter()
            .find(|theme| theme.id == id)
            .or_else(|| self.themes.first())
            .expect("the design system ships at least one theme")
    }

    /// Resolve one selection. A theme that can only render one scheme keeps
    /// it, mirroring the web demo disabling the other scheme options.
    pub fn resolve(
        &self,
        selection: &ThemeSelection,
        fonts: &FontRegistry,
        system: ColorScheme,
    ) -> ResolvedTheme {
        let definition = self.theme(selection.theme());
        let requested = selection.scheme().resolve(system);
        let scheme = definition.scheme().unwrap_or(requested);
        let base = match scheme {
            ColorScheme::Light => &self.base_light,
            ColorScheme::Dark => &self.base_dark,
        };
        let font = fonts.pack(selection.font());
        let tokens = base.merged(definition.tokens());
        ResolvedTheme::new(definition.id(), font.clone(), scheme, tokens)
    }
}

/// The four selectable axes of a web surface: theme, scheme, font. The
/// language lives with the [`crate::i18n::I18n`] catalogue.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ThemeSelection {
    theme: String,
    scheme: SchemeChoice,
    font: String,
}

impl ThemeSelection {
    pub fn new() -> Self {
        Self {
            theme: "default".to_string(),
            scheme: SchemeChoice::Auto,
            font: "sans".to_string(),
        }
    }

    pub fn theme(&self) -> &str {
        &self.theme
    }

    pub fn scheme(&self) -> SchemeChoice {
        self.scheme
    }

    pub fn font(&self) -> &str {
        &self.font
    }

    pub fn set_theme(&mut self, theme: &str) {
        self.theme = theme.to_string();
    }

    pub fn set_scheme(&mut self, scheme: SchemeChoice) {
        self.scheme = scheme;
    }

    pub fn set_font(&mut self, font: &str) {
        self.font = font.to_string();
    }

    pub fn resolve(
        &self,
        themes: &ThemeRegistry,
        fonts: &FontRegistry,
        system: ColorScheme,
    ) -> ResolvedTheme {
        themes.resolve(self, fonts, system)
    }
}

impl Default for ThemeSelection {
    fn default() -> Self {
        Self::new()
    }
}

/// A selection resolved against the base tokens: every custom property a
/// component can read, already following `var()` chains.
#[derive(Clone, Debug)]
pub struct ResolvedTheme {
    theme_id: String,
    font: FontPack,
    scheme: ColorScheme,
    tokens: TokenSet,
}

impl ResolvedTheme {
    pub fn new(theme_id: &str, font: FontPack, scheme: ColorScheme, tokens: TokenSet) -> Self {
        Self {
            theme_id: theme_id.to_string(),
            font,
            scheme,
            tokens,
        }
    }

    pub fn theme_id(&self) -> &str {
        &self.theme_id
    }

    pub fn font_id(&self) -> &str {
        self.font.id()
    }

    pub fn scheme(&self) -> ColorScheme {
        self.scheme
    }

    pub fn tokens(&self) -> &TokenSet {
        &self.tokens
    }

    /// A semantic colour. A missing token resolves to magenta so an
    /// incomplete theme is impossible to miss while developing.
    pub fn color(&self, name: &str) -> Hsla {
        self.tokens
            .color(name)
            .map(Hsla::from)
            .unwrap_or_else(|| Hsla::from(CssColor::rgb(255, 0, 255)))
    }

    pub fn bg(&self) -> Hsla {
        self.color("bg")
    }

    pub fn surface(&self) -> Hsla {
        self.color("surface")
    }

    pub fn border(&self) -> Hsla {
        self.color("border")
    }

    pub fn text(&self) -> Hsla {
        self.color("text")
    }

    pub fn muted(&self) -> Hsla {
        self.color("muted")
    }

    pub fn accent(&self) -> Hsla {
        self.color("accent")
    }

    pub fn danger(&self) -> Hsla {
        self.color("danger")
    }

    pub fn ok(&self) -> Hsla {
        self.color("ok")
    }

    pub fn warn(&self) -> Hsla {
        self.color("warn")
    }

    pub fn on_accent(&self) -> Hsla {
        self.color("on-accent")
    }

    pub fn on_danger(&self) -> Hsla {
        self.color("on-danger")
    }

    /// The modal backdrop colour, when a theme sets one.
    pub fn backdrop(&self) -> Hsla {
        self.color("backdrop")
    }

    pub fn radius(&self) -> Pixels {
        self.length("radius", px(12.0))
    }

    pub fn radius_sm(&self) -> Pixels {
        self.length("radius-sm", px(6.0))
    }

    pub fn radius_card(&self) -> Pixels {
        self.length("radius-card", self.radius())
    }

    pub fn radius_control(&self) -> Pixels {
        self.length("radius-control", self.radius_sm())
    }

    pub fn radius_pill(&self) -> Pixels {
        self.length("radius-pill", px(999.0))
    }

    pub fn border_width(&self) -> Pixels {
        self.length("border-width", px(1.0))
    }

    /// One step of the spacing scale (`--space-1` ... `--space-6`).
    pub fn space(&self, step: u8) -> Pixels {
        self.length(&format!("space-{step}"), px(4.0 * f32::from(step)))
    }

    pub fn font_sans(&self) -> FontStack {
        self.font.sans()
    }

    pub fn font_mono(&self) -> FontStack {
        self.font.mono()
    }

    pub fn font_display(&self) -> FontStack {
        self.font.display()
    }

    fn length(&self, name: &str, fallback: Pixels) -> Pixels {
        self.tokens
            .length(name)
            .map(|length| px(length.pixels(BASE_FONT_SIZE)))
            .unwrap_or(fallback)
    }

    /// The resolved theme every RhoSocial component reads.
    pub fn global(cx: &App) -> &Self {
        cx.global::<Self>()
    }

    /// Make this theme the application theme: project it onto GPUI Kit's
    /// components, keep it as a global for the RhoSocial components, and
    /// refresh every window.
    pub fn install(self, cx: &mut App) {
        self.apply(cx);
        cx.set_global(self);
        cx.refresh_windows();
    }

    /// Install this theme into the GPUI Kit component layer and refresh every
    /// window.
    pub fn apply(&self, cx: &mut App) {
        Theme::change(self.scheme.theme_mode(), None, cx);
        let radius = self.radius_control();
        let radius_lg = self.radius_card();
        let font_family = self.font_sans().primary_shared();
        let mono_font_family = self.font_mono().primary_shared();
        Theme::update(cx, |theme| {
            let mut colors = theme.colors;
            self.project_component_colors(&mut colors);
            theme.colors = colors;
            theme.radius = radius;
            theme.radius_lg = radius_lg;
            theme.font_family = font_family.clone();
            theme.mono_font_family = mono_font_family.clone();
            theme.font_size = px(BASE_FONT_SIZE);
            theme.shadow = true;
        });
    }

    /// Map the RhoSocial semantic tokens onto GPUI Kit's component palette.
    pub fn project_component_colors(&self, colors: &mut ThemeColor) {
        let bg = self.bg();
        let surface = self.surface();
        let border = self.border();
        let text = self.text();
        let muted = self.muted();
        let accent = self.accent();
        let on_accent = self.on_accent();
        let danger = self.danger();
        let on_danger = self.on_danger();
        let success = self.ok();
        let warning = self.warn();

        colors.background = bg;
        colors.foreground = text;
        colors.border = border;
        colors.input = border;
        colors.ring = accent;
        colors.caret = text;

        colors.primary = accent;
        colors.primary_foreground = on_accent;
        colors.primary_hover = accent;
        colors.primary_active = accent;

        colors.secondary = surface;
        colors.secondary_foreground = text;
        colors.secondary_hover = border;
        colors.secondary_active = border;

        colors.accent = surface;
        colors.accent_foreground = text;
        colors.muted = border;
        colors.muted_foreground = muted;

        colors.popover = surface;
        colors.popover_foreground = text;

        colors.danger = danger;
        colors.danger_foreground = on_danger;
        colors.danger_hover = danger;
        colors.danger_active = danger;

        colors.success = success;
        colors.success_foreground = on_accent;
        colors.success_hover = success;
        colors.success_active = success;

        colors.warning = warning;
        colors.warning_foreground = on_accent;
        colors.warning_hover = warning;
        colors.warning_active = warning;

        colors.info = accent;
        colors.info_foreground = on_accent;
        colors.info_hover = accent;
        colors.info_active = accent;

        colors.link = accent;
        colors.link_hover = accent;
        colors.link_active = accent;

        colors.button = surface;
        colors.button_foreground = text;
        colors.button_hover = border;
        colors.button_active = border;
        colors.button_primary = accent;
        colors.button_primary_foreground = on_accent;
        colors.button_primary_hover = accent;
        colors.button_primary_active = accent;
        colors.button_secondary = surface;
        colors.button_secondary_foreground = text;
        colors.button_secondary_hover = border;
        colors.button_secondary_active = border;
        colors.button_danger = danger;
        colors.button_danger_foreground = on_danger;
        colors.button_danger_hover = danger;
        colors.button_danger_active = danger;
        colors.button_success = success;
        colors.button_success_foreground = on_accent;
        colors.button_success_hover = success;
        colors.button_success_active = success;
        colors.button_warning = warning;
        colors.button_warning_foreground = on_accent;
        colors.button_warning_hover = warning;
        colors.button_warning_active = warning;
        colors.button_info = accent;
        colors.button_info_foreground = on_accent;
        colors.button_info_hover = accent;
        colors.button_info_active = accent;

        colors.list = surface;
        colors.list_hover = border;
        colors.list_active = border;
        colors.list_even = bg;
        colors.list_head = surface;

        colors.table = surface;
        colors.table_head = surface;
        colors.table_head_foreground = muted;
        colors.table_foot = surface;
        colors.table_foot_foreground = muted;
        colors.table_hover = border;
        colors.table_even = bg;
        colors.table_row_border = border;
        colors.table_active = border;
        colors.table_active_border = accent;

        colors.tab = surface;
        colors.tab_active = bg;
        colors.tab_active_foreground = text;
        colors.tab_bar = surface;
        colors.tab_bar_segmented = border;
        colors.tab_foreground = muted;

        colors.sidebar = surface;
        colors.sidebar_foreground = text;
        colors.sidebar_border = border;
        colors.sidebar_accent = border;
        colors.sidebar_accent_foreground = text;
        colors.sidebar_primary = accent;
        colors.sidebar_primary_foreground = on_accent;

        colors.title_bar = surface;
        colors.title_bar_border = border;
        colors.status_bar = surface;
        colors.status_bar_border = border;

        colors.scrollbar = surface;
        colors.scrollbar_thumb = border;
        colors.scrollbar_thumb_hover = muted;

        colors.selection = Hsla { a: 0.28, ..accent };
        colors.switch = border;
        colors.switch_thumb = text;
        colors.progress_bar = accent;
        colors.slider_bar = border;
        colors.slider_thumb = accent;
        colors.skeleton = border;
        colors.overlay = self.backdrop();

        colors.accordion = surface;
        colors.group_box = surface;
        colors.group_box_foreground = text;

        colors.chart_1 = accent;
        colors.chart_2 = success;
        colors.chart_3 = warning;
        colors.chart_4 = danger;
        colors.chart_5 = muted;
        colors.chart_grid = border;
    }
}

impl Global for ResolvedTheme {}

impl From<CssColor> for Hsla {
    fn from(color: CssColor) -> Self {
        Hsla::from(Rgba {
            r: f32::from(color.red()) / 255.0,
            g: f32::from(color.green()) / 255.0,
            b: f32::from(color.blue()) / 255.0,
            a: color.alpha(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn theme_names_are_readable() {
        assert_eq!(ThemeDefinition::display_name("rose-pine"), "Rose Pine");
        assert_eq!(
            ThemeDefinition::display_name("high-contrast"),
            "High Contrast"
        );
    }

    #[test]
    fn resolves_theme_and_font_overlays() {
        let mut base = TokenSet::new();
        base.insert("--bg", "#ffffff");
        base.insert("--text", "#111111");
        base.insert("--font-sans", "system-ui");
        let registry = ThemeRegistry::new(
            base.clone(),
            base.clone(),
            vec![
                ThemeDefinition::parse(
                    "default",
                    ":root[data-theme=\"default\"] { --bg: #ffffff; }",
                ),
                ThemeDefinition::parse(
                    "aurora",
                    ":root[data-theme=\"aurora\"] { color-scheme: dark; --bg: #000000; }",
                ),
            ],
        );
        let fonts = FontRegistry::new(vec![crate::fonts::FontPack::new("sans", base)]);
        let resolved = registry.resolve(&ThemeSelection::new(), &fonts, ColorScheme::Light);
        assert_eq!(resolved.theme_id(), "default");
        assert_eq!(resolved.scheme(), ColorScheme::Light);

        let selection = ThemeSelection {
            theme: "aurora".to_string(),
            ..ThemeSelection::new()
        };
        let resolved = registry.resolve(&selection, &fonts, ColorScheme::Light);
        assert_eq!(resolved.theme_id(), "aurora");
        assert_eq!(resolved.scheme(), ColorScheme::Dark);
        assert_eq!(resolved.bg(), Hsla::from(CssColor::rgb(0, 0, 0)));
    }
}
