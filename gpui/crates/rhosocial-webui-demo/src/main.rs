// gpui/crates/rhosocial-webui-demo/src/main.rs
//
// Entry point of the native RhoSocial webui demo.

mod app;
mod chat;
mod locales;
mod pickers;
mod scenes;

use gpui_kit::component::Theme;
use gpui_kit::prelude::*;
use gpui_kit::{App, Bounds, TitlebarOptions, WindowBounds, WindowOptions, px, size};

use crate::app::WebuiDemo;

fn main() {
    gpui_kit::application()
        .with_assets(gpui_kit::assets::Assets)
        .run(|cx: &mut App| {
            gpui_kit::init(cx);
            Theme::sync_system_appearance(None, cx);
            let bounds = Bounds::centered(None, size(px(1280.0), px(860.0)), cx);
            gpui_kit::open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    titlebar: Some(TitlebarOptions {
                        title: Some("RhoSocial WebUI · GPUI".into()),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
                cx,
                |window, cx| cx.new(|cx| WebuiDemo::new(window, cx)),
            )
            .detach_and_log_err(cx);
            cx.activate(true);
        });
}
