// gpui/crates/rhosocial-webui-gpui/src/components/mod.rs
//
// Shared primitives of the native design system. Each one reads the resolved
// theme and nothing else, so the same component renders under every theme.

pub mod badge;
pub mod card;
pub mod stat;

pub use badge::{Badge, BadgeTone};
pub use card::Card;
pub use stat::Stat;
