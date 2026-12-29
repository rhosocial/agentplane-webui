# gpui -- native target of the RhoSocial design system

Rust implementation of the `rhosocial-webui` design system and its demos,
rendered with **GPUI + GPUI Kit** (Longbridge's `gpui-kit`, which bundles
GPUI, `gpui-base` and `gpui-component`).

The web package stays the source of truth. This workspace embeds
`../src/rhosocial/webui/static` at build time and resolves the same tokens,
themes, font packs and message catalogues at runtime, so a token change reaches
both targets without a second copy.

## Layout

```
gpui/
├── Cargo.toml                     workspace
└── crates/
    ├── rhosocial-webui-gpui/      the native design system library
    │   ├── build.rs               embeds tokens.css, themes/*.css, fonts/*.css
    │   └── src/
    │       ├── tokens.rs          CSS parsing: rules, custom properties, colours, lengths
    │       ├── theme.rs           theme registry + resolution + GPUI Kit projection
    │       ├── fonts.rs           font-pack registry and family stacks
    │       ├── i18n.rs            message catalogues, placeholders, writing direction
    │       └── components/        shared primitives (badge, card, stat, ...)
    └── rhosocial-webui-demo/      the native demo application
        ├── build.rs               embeds ../demo/locales/*.json
        └── src/
            ├── main.rs            window entry point
            ├── app.rs             demo shell: axes pickers, scene switch
            ├── locales.rs         the 24 catalogues
            └── scenes/            one module per web demo page
```

## Design rules

- **CSS is the single source of truth.** Rust never re-declares a colour, radius
  or font stack that the web design system already declares.
- **Own the presentation, reuse the behaviour.** `gpui-base` supplies interaction
  behaviour; the RhoSocial look comes from this crate's resolved tokens.
  `gpui-component` is used where a component is hard to get right (dock, table,
  code editor, markdown text).
- **No module-level free functions.** Logic belongs to a type: `TokenSet`,
  `ThemeRegistry`, `FontRegistry`, `I18n`, `GalleryScene`, ...
- **The backend is unchanged.** The Rust client is another front end for the
  existing Python demo server (`../demo/server.py`): static files, `/demo/stream`
  SSE and the `/chat/api/*` session protocol. Nothing in the backend moves.

## Milestones

| Milestone | Content |
| --- | --- |
| M0 (current) | Workspace, token/theme/font/i18n pipeline, demo shell with the four axes, gallery scenes (dashboard, forms, marketing, states, components) and the chat console layout |
| M1 | Chat console wired to the existing SSE backend: sessions, streaming text/thinking, tool calls, artifacts, approvals |
| M2 | Copilot shells (NLQ, article, CAD, slides) on the shared chat components |
| M3 | Artifact work surfaces: native editors, SVG/vector drawings, slide stage, 3D viewport decision (webview vs wgpu) |

## Commands

```powershell
cd agentplane-webui\gpui
cargo run -p rhosocial-webui-demo        # launch the demo
cargo test --workspace                  # unit tests
cargo clippy --workspace --all-targets   # static checks
cargo fmt --check                       # formatting
```

Run the existing web demo server for the chat backend (unchanged):

```powershell
cd agentplane-webui
.\.venv3.14\Scripts\python.exe demo\server.py
```

## Platform

Windows 11 is the primary development platform (MSVC toolchain, DirectX 11
backend). GPUI Kit also targets macOS and Linux, and the CSS parser and theme
registry are platform-independent.
