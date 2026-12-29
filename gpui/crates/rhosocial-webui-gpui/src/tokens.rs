// gpui/crates/rhosocial-webui-gpui/src/tokens.rs
//
// Parses the declarative half of the web design system: stylesheets, custom
// properties, colours and lengths. Nothing here knows about GPUI, so the
// parsing rules can be unit-tested without a window.

use std::collections::BTreeMap;
use std::collections::btree_map::Iter as MapIter;

/// One block of a stylesheet: a selector, its enclosing media query (if any)
/// and the declarations it sets.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rule {
    selector: String,
    media: Option<String>,
    declarations: TokenSet,
}

impl Rule {
    pub fn new(selector: &str, media: Option<&str>, declarations: TokenSet) -> Self {
        Self {
            selector: selector.trim().to_string(),
            media: media.map(|media| media.trim().to_string()),
            declarations,
        }
    }

    pub fn selector(&self) -> &str {
        &self.selector
    }

    pub fn media(&self) -> Option<&str> {
        self.media.as_deref()
    }

    pub fn declarations(&self) -> &TokenSet {
        &self.declarations
    }
}

/// A parsed stylesheet, kept as its ordered list of rules.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Stylesheet {
    rules: Vec<Rule>,
}

impl Stylesheet {
    pub fn new() -> Self {
        Self::default()
    }

    /// Parse a stylesheet. Comments are dropped, `@media` blocks keep their
    /// condition on every rule they contain, and other at-rules are read as
    /// ordinary blocks.
    pub fn parse(source: &str) -> Self {
        let stripped = CommentScanner::strip(source);
        let mut parser = BlockParser::new(&stripped);
        let mut rules = Vec::new();
        parser.read_rules(None, &mut rules);
        Self { rules }
    }

    pub fn rules(&self) -> &[Rule] {
        &self.rules
    }

    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }

    /// Rules whose selector contains `fragment` and that are not inside a
    /// media query.
    pub fn plain_rules_matching<'a>(&'a self, fragment: &'a str) -> impl Iterator<Item = &'a Rule> {
        self.rules
            .iter()
            .filter(move |rule| rule.media.is_none() && rule.selector.contains(fragment))
    }

    /// Rules whose selector contains `fragment` and that sit inside a media
    /// query containing `media`.
    pub fn media_rules_matching<'a>(
        &'a self,
        fragment: &'a str,
        media: &'a str,
    ) -> impl Iterator<Item = &'a Rule> {
        self.rules.iter().filter(move |rule| {
            rule.selector.contains(fragment)
                && rule
                    .media
                    .as_deref()
                    .is_some_and(|query| query.contains(media))
        })
    }
}

/// A set of CSS declarations (custom properties and plain properties alike),
/// keyed by name without the leading `--`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TokenSet {
    values: BTreeMap<String, String>,
}

impl TokenSet {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert(&mut self, name: &str, value: &str) {
        self.values
            .insert(TokenSet::normalize_name(name), value.trim().to_string());
    }

    pub fn extend(&mut self, other: &TokenSet) {
        for (name, value) in other.iter() {
            self.values.insert(name.to_string(), value.to_string());
        }
    }

    pub fn merged(&self, other: &TokenSet) -> TokenSet {
        let mut merged = self.clone();
        merged.extend(other);
        merged
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.values
            .get(&TokenSet::normalize_name(name))
            .map(String::as_str)
    }

    pub fn contains(&self, name: &str) -> bool {
        self.values.contains_key(&TokenSet::normalize_name(name))
    }

    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }

    pub fn len(&self) -> usize {
        self.values.len()
    }

    pub fn iter(&self) -> MapIter<'_, String, String> {
        self.values.iter()
    }

    /// The value with every `var(--name)` reference expanded, or `None` when a
    /// reference does not resolve or the chain loops.
    pub fn resolved(&self, name: &str) -> Option<String> {
        self.resolve_depth(name, 0)
    }

    /// The resolved value as a colour.
    pub fn color(&self, name: &str) -> Option<CssColor> {
        CssColor::parse(&self.resolved(name)?)
    }

    /// The resolved value as a length.
    pub fn length(&self, name: &str) -> Option<CssLength> {
        CssLength::parse(&self.resolved(name)?)
    }

    fn resolve_depth(&self, name: &str, depth: usize) -> Option<String> {
        const MAX_DEPTH: usize = 16;
        if depth > MAX_DEPTH {
            return None;
        }
        let raw = self.get(name)?;
        let Some(reference) = VarReference::parse(raw) else {
            return Some(raw.to_string());
        };
        self.resolve_depth(reference.name, depth + 1)
            .or_else(|| reference.fallback.map(str::to_string))
    }

    fn normalize_name(name: &str) -> String {
        name.trim().trim_start_matches("--").to_string()
    }
}

/// One `var()` reference, possibly with a fallback.
struct VarReference<'a> {
    name: &'a str,
    fallback: Option<&'a str>,
}

impl<'a> VarReference<'a> {
    fn parse(value: &'a str) -> Option<Self> {
        let trimmed = value.trim();
        let inner = trimmed.strip_prefix("var(")?.strip_suffix(')')?;
        let mut parts = inner.splitn(2, ',');
        let name = parts.next()?.trim().trim_start_matches("--");
        let fallback = parts.next().map(str::trim);
        Some(Self { name, fallback })
    }
}

/// A colour written by the design system: hex or `rgb()/rgba()`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CssColor {
    red: u8,
    green: u8,
    blue: u8,
    alpha: f32,
}

impl CssColor {
    pub fn rgb(red: u8, green: u8, blue: u8) -> Self {
        Self {
            red,
            green,
            blue,
            alpha: 1.0,
        }
    }

    pub fn rgba(red: u8, green: u8, blue: u8, alpha: f32) -> Self {
        Self {
            red,
            green,
            blue,
            alpha: alpha.clamp(0.0, 1.0),
        }
    }

    /// Parse `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(...)` and
    /// `rgba(...)`, both the comma and the space/slash syntaxes.
    pub fn parse(value: &str) -> Option<Self> {
        let value = value.trim();
        if let Some(hex) = value.strip_prefix('#') {
            return Self::from_hex(hex);
        }
        let lower = value.to_ascii_lowercase();
        if lower.starts_with("rgb(") || lower.starts_with("rgba(") {
            let open = value.find('(')?;
            let inner = value.get(open + 1..)?.strip_suffix(')')?;
            return Self::from_rgb_function(inner);
        }
        if lower == "transparent" {
            return Some(Self::rgba(0, 0, 0, 0.0));
        }
        None
    }

    pub fn red(&self) -> u8 {
        self.red
    }

    pub fn green(&self) -> u8 {
        self.green
    }

    pub fn blue(&self) -> u8 {
        self.blue
    }

    pub fn alpha(&self) -> f32 {
        self.alpha
    }

    pub fn is_opaque(&self) -> bool {
        self.alpha >= 1.0
    }

    fn from_hex(hex: &str) -> Option<Self> {
        let digits: Vec<u8> = hex
            .chars()
            .map(|character| character.to_digit(16).map(|digit| digit as u8))
            .collect::<Option<Vec<u8>>>()?;
        let (red, green, blue, alpha) = match digits.as_slice() {
            [value] => (*value * 17, *value * 17, *value * 17, 1.0),
            [value, alpha] => (*value * 17, *value * 17, *value * 17, *alpha as f32 / 15.0),
            [r, g, b] => (*r * 17, *g * 17, *b * 17, 1.0),
            [r, g, b, a] => (*r * 17, *g * 17, *b * 17, *a as f32 / 15.0),
            [r1, r2, g1, g2, b1, b2] => (r1 * 16 + r2, g1 * 16 + g2, b1 * 16 + b2, 1.0),
            [r1, r2, g1, g2, b1, b2, a1, a2] => (
                r1 * 16 + r2,
                g1 * 16 + g2,
                b1 * 16 + b2,
                (a1 * 16 + a2) as f32 / 255.0,
            ),
            _ => return None,
        };
        Some(Self::rgba(red, green, blue, alpha))
    }

    fn from_rgb_function(inner: &str) -> Option<Self> {
        let (channels, slash_alpha) = match inner.split_once('/') {
            Some((channels, alpha)) => (channels, Some(alpha)),
            None => (inner, None),
        };
        let components: Vec<&str> = channels
            .split(|character: char| character == ',' || character.is_whitespace())
            .filter(|part| !part.is_empty())
            .collect();
        if components.len() < 3 || components.len() > 4 {
            return None;
        }
        let channel = |part: &str| -> Option<u8> {
            if let Some(percent) = part.strip_suffix('%') {
                let value: f32 = percent.parse().ok()?;
                Some((value / 100.0 * 255.0).round().clamp(0.0, 255.0) as u8)
            } else {
                let value: f32 = part.parse().ok()?;
                Some(value.round().clamp(0.0, 255.0) as u8)
            }
        };
        let alpha_component = slash_alpha.or_else(|| components.get(3).copied());
        let alpha = alpha_component
            .and_then(|alpha| {
                let alpha = alpha.trim();
                match alpha.strip_suffix('%') {
                    Some(percent) => percent.parse::<f32>().ok().map(|value| value / 100.0),
                    None => alpha.parse::<f32>().ok(),
                }
            })
            .map(|alpha| alpha.clamp(0.0, 1.0))
            .unwrap_or(1.0);
        Some(Self::rgba(
            channel(components[0])?,
            channel(components[1])?,
            channel(components[2])?,
            alpha,
        ))
    }
}

/// A length written by the design system, with its unit kept until a base
/// font size is known.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CssLength {
    value: f32,
    unit: LengthUnit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LengthUnit {
    Pixels,
    RootEm,
    Em,
    Percent,
    Unitless,
}

impl CssLength {
    pub fn px(value: f32) -> Self {
        Self {
            value,
            unit: LengthUnit::Pixels,
        }
    }

    pub fn rem(value: f32) -> Self {
        Self {
            value,
            unit: LengthUnit::RootEm,
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        let value = value.trim();
        if let Some(number) = value.strip_suffix("px") {
            return Some(Self {
                value: number.trim().parse().ok()?,
                unit: LengthUnit::Pixels,
            });
        }
        if let Some(number) = value.strip_suffix("rem") {
            return Some(Self {
                value: number.trim().parse().ok()?,
                unit: LengthUnit::RootEm,
            });
        }
        if let Some(number) = value.strip_suffix("em") {
            return Some(Self {
                value: number.trim().parse().ok()?,
                unit: LengthUnit::Em,
            });
        }
        if let Some(number) = value.strip_suffix('%') {
            return Some(Self {
                value: number.trim().parse().ok()?,
                unit: LengthUnit::Percent,
            });
        }
        Some(Self {
            value: value.parse().ok()?,
            unit: LengthUnit::Unitless,
        })
    }

    /// The length in CSS pixels, using `base` for the root font size.
    pub fn pixels(&self, base: f32) -> f32 {
        match self.unit {
            LengthUnit::Pixels => self.value,
            LengthUnit::RootEm | LengthUnit::Em => self.value * base,
            LengthUnit::Percent => self.value / 100.0 * base,
            LengthUnit::Unitless => self.value,
        }
    }
}

/// Drops CSS comments while leaving string literals untouched.
struct CommentScanner;

impl CommentScanner {
    fn strip(source: &str) -> String {
        let mut result = String::with_capacity(source.len());
        let mut chars = source.chars().peekable();
        let mut quote: Option<char> = None;
        while let Some(character) = chars.next() {
            match quote {
                Some(open) => {
                    result.push(character);
                    if character == open {
                        quote = None;
                    }
                }
                None if character == '"' || character == '\'' => {
                    quote = Some(character);
                    result.push(character);
                }
                None if character == '/' && chars.peek() == Some(&'*') => {
                    chars.next();
                    while let Some(next) = chars.next() {
                        if next == '*' && chars.peek() == Some(&'/') {
                            chars.next();
                            break;
                        }
                    }
                }
                None => result.push(character),
            }
        }
        result
    }
}

/// Reads balanced `{}` blocks out of already comment-free CSS.
struct BlockParser {
    source: Vec<char>,
    offset: usize,
}

impl BlockParser {
    fn new(source: &str) -> Self {
        Self {
            source: source.chars().collect(),
            offset: 0,
        }
    }

    fn read_rules(&mut self, media: Option<&str>, rules: &mut Vec<Rule>) {
        while let Some((header, body)) = self.next_block() {
            if header.starts_with('@') {
                let condition = match media {
                    Some(outer) => format!("{outer} and {header}"),
                    None => header.clone(),
                };
                BlockParser::new(&body).read_rules(Some(&condition), rules);
            } else {
                let declarations = Declarations::parse(&body);
                rules.push(Rule::new(&header, media, declarations));
            }
        }
    }

    fn next_block(&mut self) -> Option<(String, String)> {
        // Skip whitespace and stray semicolons between rules.
        while self.offset < self.source.len()
            && (self.source[self.offset].is_whitespace() || self.source[self.offset] == ';')
        {
            self.offset += 1;
        }
        if self.offset >= self.source.len() {
            return None;
        }
        let start = self.offset;
        let open = self.find_opening_brace()?;
        let header: String = self.source[start..open].iter().collect();
        let body_start = self.offset;
        let body = self.read_until_closing_brace(body_start)?;
        Some((header.trim().to_string(), body))
    }

    fn find_opening_brace(&mut self) -> Option<usize> {
        let mut quote: Option<char> = None;
        while self.offset < self.source.len() {
            let character = self.source[self.offset];
            match quote {
                Some(open) => {
                    if character == open {
                        quote = None;
                    }
                }
                None => match character {
                    '"' | '\'' => quote = Some(character),
                    '{' => {
                        self.offset += 1;
                        return Some(self.offset - 1);
                    }
                    _ => {}
                },
            }
            self.offset += 1;
        }
        None
    }

    /// Consume the block body up to its matching brace, leaving the offset
    /// just past the brace.
    fn read_until_closing_brace(&mut self, body_start: usize) -> Option<String> {
        let mut quote: Option<char> = None;
        let mut depth = 1usize;
        while self.offset < self.source.len() {
            let character = self.source[self.offset];
            match quote {
                Some(open) => {
                    if character == open {
                        quote = None;
                    }
                }
                None => match character {
                    '"' | '\'' => quote = Some(character),
                    '{' => depth += 1,
                    '}' => {
                        depth -= 1;
                        if depth == 0 {
                            let body: String =
                                self.source[body_start..self.offset].iter().collect();
                            self.offset += 1;
                            return Some(body);
                        }
                    }
                    _ => {}
                },
            }
            self.offset += 1;
        }
        None
    }
}

/// Splits a declaration block into a [`TokenSet`].
struct Declarations;

impl Declarations {
    fn parse(body: &str) -> TokenSet {
        let mut tokens = TokenSet::new();
        for declaration in Declarations::split(body) {
            let Some((name, value)) = declaration.split_once(':') else {
                continue;
            };
            if value.trim().is_empty() {
                continue;
            }
            tokens.insert(name, value);
        }
        tokens
    }

    /// Split on `;` outside strings and parentheses.
    fn split(body: &str) -> Vec<String> {
        let mut parts = Vec::new();
        let mut current = String::new();
        let mut quote: Option<char> = None;
        let mut depth = 0usize;
        for character in body.chars() {
            match quote {
                Some(open) => {
                    current.push(character);
                    if character == open {
                        quote = None;
                    }
                }
                None => match character {
                    '"' | '\'' => {
                        quote = Some(character);
                        current.push(character);
                    }
                    '(' => {
                        depth += 1;
                        current.push(character);
                    }
                    ')' => {
                        depth = depth.saturating_sub(1);
                        current.push(character);
                    }
                    ';' if depth == 0 => {
                        if !current.trim().is_empty() {
                            parts.push(std::mem::take(&mut current));
                        }
                    }
                    _ => current.push(character),
                },
            }
        }
        if !current.trim().is_empty() {
            parts.push(current);
        }
        parts
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hex_colours() {
        assert_eq!(CssColor::parse("#ff0000"), Some(CssColor::rgb(255, 0, 0)));
        assert_eq!(CssColor::parse("#0f0"), Some(CssColor::rgb(0, 255, 0)));
        let translucent = CssColor::parse("#00000080").expect("colour");
        assert_eq!(translucent.alpha(), 128.0 / 255.0);
    }

    #[test]
    fn parses_space_slash_rgba() {
        let colour = CssColor::parse("rgb(0 0 0 / 0.45)").expect("colour");
        assert_eq!((colour.red(), colour.green(), colour.blue()), (0, 0, 0));
        assert!((colour.alpha() - 0.45).abs() < f32::EPSILON);
    }

    #[test]
    fn parses_comma_rgba() {
        let colour = CssColor::parse("rgba(255, 255, 255, 0.04)").expect("colour");
        assert_eq!(
            (colour.red(), colour.green(), colour.blue()),
            (255, 255, 255)
        );
        assert!((colour.alpha() - 0.04).abs() < f32::EPSILON);
    }

    #[test]
    fn resolves_var_chains() {
        let mut tokens = TokenSet::new();
        tokens.insert("--radius", "12px");
        tokens.insert("--radius-card", "var(--radius)");
        assert_eq!(tokens.resolved("radius-card").as_deref(), Some("12px"));
        assert_eq!(tokens.length("radius-card"), Some(CssLength::px(12.0)));
    }

    #[test]
    fn parses_nested_media_rules() {
        let sheet = Stylesheet::parse(
            ":root { --bg: #fff; }\n@media (prefers-color-scheme: dark) { :root { --bg: #000; } }",
        );
        assert_eq!(sheet.plain_rules_matching(":root").count(), 1);
        assert_eq!(
            sheet
                .media_rules_matching(":root", "prefers-color-scheme: dark")
                .count(),
            1
        );
    }

    #[test]
    fn keeps_semicolons_inside_strings_out_of_the_split() {
        let sheet = Stylesheet::parse(":root { --font: 'A; B', sans-serif; --bg: red; }");
        let rule = sheet.rules().first().expect("rule");
        assert_eq!(rule.declarations().get("font"), Some("'A; B', sans-serif"));
        assert_eq!(rule.declarations().get("bg"), Some("red"));
    }
}
