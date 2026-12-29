// gpui/crates/rhosocial-webui-demo/src/locales.rs
//
// The demo's 24 message catalogues, embedded from the web demo's JSON files.

use std::collections::BTreeMap;

use rhosocial_webui_gpui::{Catalog, I18n};

mod generated {
    include!(concat!(env!("OUT_DIR"), "/locales_data.rs"));
}

/// Builds the demo's translation catalogue set.
pub struct Locales;

impl Locales {
    /// Every embedded language, keyed by its registry id.
    pub fn catalogs() -> BTreeMap<String, Catalog> {
        generated::LOCALES
            .iter()
            .filter_map(|(id, source)| {
                Catalog::from_json(source)
                    .ok()
                    .map(|catalog| (id.to_string(), catalog))
            })
            .collect()
    }

    /// The demo catalogue with English as the source language.
    pub fn i18n() -> I18n {
        I18n::new(Locales::catalogs(), "en")
    }

    /// The registry ids, for the language picker.
    pub fn languages() -> Vec<String> {
        generated::LOCALES
            .iter()
            .map(|(id, _)| id.to_string())
            .collect()
    }

    /// The language's own name, shown in the picker. Unknown ids are shown
    /// as-is.
    pub fn native_name(id: &str) -> &str {
        match id {
            "ar" => "العربية",
            "bn" => "বাংলা",
            "cs" => "Čeština",
            "de" => "Deutsch",
            "el" => "Ελληνικά",
            "en" => "English",
            "es" => "Español",
            "fa" => "فارسی",
            "fr" => "Français",
            "hi" => "हिन्दी",
            "id" => "Bahasa Indonesia",
            "it" => "Italiano",
            "ja" => "日本語",
            "ko" => "한국어",
            "nl" => "Nederlands",
            "pl" => "Polski",
            "pt" => "Português",
            "ro" => "Română",
            "ru" => "Русский",
            "th" => "ไทย",
            "tr" => "Türkçe",
            "uk" => "Українська",
            "vi" => "Tiếng Việt",
            "zh-CN" => "简体中文",
            other => other,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switching_the_language_changes_the_message() {
        let mut i18n = Locales::i18n();
        assert_eq!(i18n.t_or("tab.dashboard", "?"), "Dashboard");
        i18n.set_language("zh-CN");
        assert_ne!(i18n.t_or("tab.dashboard", "?"), "Dashboard");
        assert_ne!(i18n.t_or("tab.dashboard", "?"), "?");
        i18n.set_language("ar");
        assert!(i18n.direction().is_rtl());
    }

    #[test]
    fn every_locale_has_a_native_name() {
        for id in Locales::languages() {
            assert_ne!(Locales::native_name(&id), id.as_str(), "{id} is named");
        }
    }
}
