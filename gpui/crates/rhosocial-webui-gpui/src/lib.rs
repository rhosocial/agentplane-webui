// gpui/crates/rhosocial-webui-gpui/src/lib.rs
//
// Native (GPUI + GPUI Kit) design system of the RhoSocial web surfaces.
//
// The web package owns the design data (tokens, themes, font packs, message
// catalogues); this crate embeds that data, resolves it into native values,
// and renders the same component vocabulary on GPUI.

mod generated {
    include!(concat!(env!("OUT_DIR"), "/registry_data.rs"));
}

pub mod components;
pub mod fonts;
pub mod i18n;
pub mod theme;
pub mod tokens;

pub use components::{Badge, BadgeTone, Card, Stat};
pub use fonts::{FontPack, FontRegistry, FontStack};
pub use i18n::{Catalog, Direction, I18n};
pub use theme::{
    ColorScheme, ResolvedTheme, SchemeChoice, ThemeDefinition, ThemeRegistry, ThemeSelection,
};
pub use tokens::{CssColor, CssLength, Rule, Stylesheet, TokenSet};
