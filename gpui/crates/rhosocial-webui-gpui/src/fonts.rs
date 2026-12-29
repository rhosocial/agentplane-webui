// gpui/crates/rhosocial-webui-gpui/src/fonts.rs
//
// Font packs of the web design system. A pack is a set of `--font-*` custom
// properties; the family stacks stay CSS text until a component asks for the
// primary family, so a missing web font degrades to the next entry exactly as
// it does in a browser.

use gpui_kit::{FontWeight, SharedString};

use crate::tokens::{Stylesheet, TokenSet};

/// A CSS font-family stack, normalized for GPUI.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FontStack {
    families: Vec<String>,
}

impl FontStack {
    /// Parse a comma-separated stack. Quotes are removed, system keywords map
    /// to GPUI's `.SystemUIFont`, and generic families are dropped because
    /// the platform text system already falls back to them.
    pub fn parse(value: &str) -> Self {
        let mut families = Vec::new();
        for entry in value.split(',') {
            let family = entry.trim().trim_matches('"').trim_matches('\'').trim();
            if family.is_empty() {
                continue;
            }
            let normalized = match family {
                "system-ui" | "-apple-system" | "BlinkMacSystemFont" | "ui-sans-serif"
                | "ui-serif" => ".SystemUIFont".to_string(),
                "sans-serif" | "serif" | "monospace" | "cursive" | "fantasy" | "ui-monospace" => {
                    continue;
                }
                other => other.to_string(),
            };
            if !families.contains(&normalized) {
                families.push(normalized);
            }
        }
        if families.is_empty() {
            families.push(".SystemUIFont".to_string());
        }
        Self { families }
    }

    /// The first family GPUI should try.
    pub fn primary(&self) -> &str {
        self.families
            .first()
            .map(String::as_str)
            .unwrap_or(".SystemUIFont")
    }

    pub fn primary_shared(&self) -> SharedString {
        SharedString::from(self.primary().to_string())
    }

    pub fn families(&self) -> &[String] {
        &self.families
    }
}

/// One font pack: its id and the `--font-*` tokens it sets.
#[derive(Clone, Debug)]
pub struct FontPack {
    id: String,
    tokens: TokenSet,
}

impl FontPack {
    pub fn new(id: &str, tokens: TokenSet) -> Self {
        Self {
            id: id.to_string(),
            tokens,
        }
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn tokens(&self) -> &TokenSet {
        &self.tokens
    }

    pub fn sans(&self) -> FontStack {
        self.stack("font-sans")
    }

    pub fn mono(&self) -> FontStack {
        self.stack("font-mono")
    }

    pub fn display(&self) -> FontStack {
        self.stack("font-display")
    }

    pub fn display_weight(&self) -> FontWeight {
        self.tokens
            .get("font-display-weight")
            .and_then(|value| value.parse::<f32>().ok())
            .map(FontWeight)
            .unwrap_or(FontWeight::BOLD)
    }

    pub fn display_tracking(&self) -> f32 {
        self.tokens
            .get("font-display-tracking")
            .and_then(|value| value.trim_end_matches("em").parse::<f32>().ok())
            .unwrap_or(-0.01)
    }

    pub fn display_leading(&self) -> f32 {
        self.tokens
            .get("font-display-leading")
            .and_then(|value| value.parse::<f32>().ok())
            .unwrap_or(1.15)
    }

    fn stack(&self, name: &str) -> FontStack {
        self.tokens
            .resolved(name)
            .map(|value| FontStack::parse(&value))
            .unwrap_or_default()
    }
}

/// Every font pack shipped by the design system, keyed by its registry id.
#[derive(Clone, Debug)]
pub struct FontRegistry {
    packs: Vec<FontPack>,
}

impl FontRegistry {
    pub fn new(packs: Vec<FontPack>) -> Self {
        Self { packs }
    }

    /// Build the registry from the embedded stylesheets, using `base` for the
    /// default pack and for values a pack does not override.
    pub fn load(base: &TokenSet) -> Self {
        let mut packs = vec![FontPack::new("sans", FontRegistry::font_tokens(base))];
        for (id, source) in crate::generated::FONTS {
            packs.push(FontRegistry::parse_pack(id, source, base));
        }
        packs.sort_by(|left, right| left.id.cmp(&right.id));
        packs.dedup_by(|left, right| left.id == right.id);
        Self { packs }
    }

    /// The typography half of the base tokens: a font pack never carries
    /// colours, so it can be overlaid without touching the theme.
    fn font_tokens(base: &TokenSet) -> TokenSet {
        let mut tokens = TokenSet::new();
        for (name, value) in base.iter() {
            if name.starts_with("font-") || name.starts_with("heading-") {
                tokens.insert(name, value);
            }
        }
        tokens
    }

    fn parse_pack(id: &str, source: &str, base: &TokenSet) -> FontPack {
        let sheet = Stylesheet::parse(source);
        let selector_fragment = format!("[data-font=\"{id}\"]");
        let mut tokens = FontRegistry::font_tokens(base);
        for rule in sheet.plain_rules_matching(&selector_fragment) {
            tokens.extend(rule.declarations());
        }
        FontPack::new(id, tokens)
    }

    pub fn ids(&self) -> Vec<&str> {
        self.packs.iter().map(FontPack::id).collect()
    }

    pub fn packs(&self) -> &[FontPack] {
        &self.packs
    }

    /// The pack with `id`, or the default pack when the id is unknown.
    pub fn pack(&self, id: &str) -> &FontPack {
        self.packs
            .iter()
            .find(|pack| pack.id == id)
            .or_else(|| self.packs.first())
            .expect("the registry always has the default pack")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_css_stacks() {
        let stack = FontStack::parse("'Inter Tight', system-ui, -apple-system, sans-serif");
        assert_eq!(stack.primary(), "Inter Tight");
        assert!(stack.families().contains(&".SystemUIFont".to_string()));
        assert!(!stack.families().contains(&"sans-serif".to_string()));
    }

    #[test]
    fn falls_back_to_the_system_font() {
        assert_eq!(FontStack::parse("sans-serif").primary(), ".SystemUIFont");
    }
}
