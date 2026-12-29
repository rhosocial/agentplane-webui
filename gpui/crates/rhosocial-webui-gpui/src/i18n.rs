// gpui/crates/rhosocial-webui-gpui/src/i18n.rs
//
// The message-catalogue mechanism of the web design system: flat key/value
// JSON catalogues with `{name}` placeholders, one catalogue per language, and
// an explicit direction policy for right-to-left languages.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::Value;

/// One language's flat message catalogue.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Catalog {
    messages: BTreeMap<String, String>,
}

impl Catalog {
    pub fn new() -> Self {
        Self::default()
    }

    /// Read a flat JSON object of string messages.
    pub fn from_json(source: &str) -> Result<Self, serde_json::Error> {
        let value: Value = serde_json::from_str(source)?;
        let mut messages = BTreeMap::new();
        if let Value::Object(entries) = value {
            for (key, entry) in entries {
                if let Value::String(message) = entry {
                    messages.insert(key, message);
                }
            }
        }
        Ok(Self { messages })
    }

    pub fn insert(&mut self, key: &str, message: &str) {
        self.messages.insert(key.to_string(), message.to_string());
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        self.messages.get(key).map(String::as_str)
    }

    pub fn len(&self) -> usize {
        self.messages.len()
    }

    pub fn is_empty(&self) -> bool {
        self.messages.is_empty()
    }

    /// The message with `{name}` placeholders replaced by `arguments`.
    pub fn format(&self, key: &str, arguments: &[(&str, &str)]) -> Option<String> {
        let message = self.get(key)?;
        let mut result = message.to_string();
        for (name, value) in arguments {
            result = result.replace(&format!("{{{name}}}"), value);
        }
        Some(result)
    }
}

/// Writing direction of a language.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Direction {
    #[default]
    Ltr,
    Rtl,
}

impl Direction {
    /// Languages written right to left, matching the web demo's `dir` policy.
    pub const RTL_LANGUAGES: &'static [&'static str] = &["ar", "fa", "he", "ur"];

    pub fn of(language: &str) -> Self {
        let primary = language.split(['-', '_']).next().unwrap_or(language);
        if Self::RTL_LANGUAGES.contains(&primary) {
            Self::Rtl
        } else {
            Self::Ltr
        }
    }

    pub fn is_rtl(self) -> bool {
        self == Self::Rtl
    }
}

/// All loaded catalogues plus the active language.
///
/// The catalogues are shared behind an [`Arc`], so a view can keep its own
/// handle on the same messages and switching a language costs two strings.
#[derive(Clone, Debug)]
pub struct I18n {
    catalogs: Arc<BTreeMap<String, Catalog>>,
    language: String,
    fallback: String,
}

impl I18n {
    pub fn new(catalogs: BTreeMap<String, Catalog>, fallback: &str) -> Self {
        let language = if catalogs.contains_key(fallback) {
            fallback.to_string()
        } else {
            catalogs
                .keys()
                .next()
                .cloned()
                .unwrap_or_else(|| fallback.to_string())
        };
        Self {
            catalogs: Arc::new(catalogs),
            language,
            fallback: fallback.to_string(),
        }
    }

    pub fn language(&self) -> &str {
        &self.language
    }

    /// Switch language; unknown ids are ignored.
    pub fn set_language(&mut self, language: &str) {
        if self.catalogs.contains_key(language) {
            self.language = language.to_string();
        }
    }

    pub fn languages(&self) -> Vec<&str> {
        self.catalogs.keys().map(String::as_str).collect()
    }

    pub fn direction(&self) -> Direction {
        Direction::of(&self.language)
    }

    /// The message for `key`: active language, then fallback, then the key
    /// itself so a missing translation is visible rather than blank.
    pub fn t(&self, key: &str) -> String {
        self.lookup(key).unwrap_or_else(|| key.to_string())
    }

    /// The message for `key`, or `fallback` when the catalogues do not have it.
    pub fn t_or(&self, key: &str, fallback: &str) -> String {
        self.lookup(key).unwrap_or_else(|| fallback.to_string())
    }

    /// The message for `key` with `{name}` placeholders replaced.
    pub fn t_args(&self, key: &str, arguments: &[(&str, &str)]) -> String {
        self.catalogs
            .get(&self.language)
            .and_then(|catalog| catalog.format(key, arguments))
            .or_else(|| {
                self.catalogs
                    .get(&self.fallback)
                    .and_then(|catalog| catalog.format(key, arguments))
            })
            .unwrap_or_else(|| key.to_string())
    }

    fn lookup(&self, key: &str) -> Option<String> {
        self.catalogs
            .get(&self.language)
            .and_then(|catalog| catalog.get(key))
            .or_else(|| {
                self.catalogs
                    .get(&self.fallback)
                    .and_then(|catalog| catalog.get(key))
            })
            .map(str::to_string)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_flat_catalogues_and_formats() {
        let catalog =
            Catalog::from_json(r#"{"hello": "Hello, {name}!", "n": 3}"#).expect("catalogue");
        assert_eq!(catalog.len(), 1);
        assert_eq!(
            catalog.format("hello", &[("name", "Rho")]).as_deref(),
            Some("Hello, Rho!")
        );
    }

    #[test]
    fn falls_back_to_the_fallback_language() {
        let mut english = Catalog::new();
        english.insert("only.en", "English");
        let mut chinese = Catalog::new();
        chinese.insert("only.zh", "中文");
        let mut catalogs = BTreeMap::new();
        catalogs.insert("en".to_string(), english);
        catalogs.insert("zh-CN".to_string(), chinese);
        let mut i18n = I18n::new(catalogs, "en");
        i18n.set_language("zh-CN");
        assert_eq!(i18n.t("only.en"), "English");
        assert_eq!(i18n.t("only.zh"), "中文");
        assert_eq!(i18n.t("missing"), "missing");
    }

    #[test]
    fn detects_rtl_languages() {
        assert!(Direction::of("ar").is_rtl());
        assert!(Direction::of("fa-IR").is_rtl());
        assert!(!Direction::of("zh-TW").is_rtl());
    }
}
