// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/three.rs
//
// Native counterpart of chat-copilot-three.html: the scene editor chrome
// (scene tree, inspector, timeline) around an isometric viewport painted with
// GPUI's canvas. The web demo's fallback renderer is 2D as well; a WebGL
// viewport is the documented webview escape hatch, not this surface.

use gpui_kit::prelude::*;
use gpui_kit::{AnyElement, Context, FontWeight, Hsla, PathBuilder, Styled, div, point, px};
use rhosocial_webui_gpui::components::Badge;
use rhosocial_webui_gpui::theme::ResolvedTheme;

use super::CopilotScene;
use super::inspector::Inspector;

/// One furniture item in the room.
struct SceneObject {
    name: &'static str,
    kind: &'static str,
    x: f32,
    z: f32,
    width: f32,
    depth: f32,
    height: f32,
    color: u32,
}

const OBJECTS: [SceneObject; 4] = [
    SceneObject {
        name: "rug",
        kind: "mesh",
        x: 1.2,
        z: 1.2,
        width: 3.0,
        depth: 2.0,
        height: 0.02,
        color: 0x8a6f4d,
    },
    SceneObject {
        name: "sofa",
        kind: "mesh",
        x: 1.6,
        z: 0.8,
        width: 2.0,
        depth: 0.8,
        height: 0.7,
        color: 0x3f6f8f,
    },
    SceneObject {
        name: "table",
        kind: "mesh",
        x: 2.4,
        z: 2.0,
        width: 1.2,
        depth: 0.8,
        height: 0.5,
        color: 0x8f5f3f,
    },
    SceneObject {
        name: "lamp",
        kind: "light",
        x: 4.2,
        z: 0.6,
        width: 0.4,
        depth: 0.4,
        height: 1.6,
        color: 0x9a8f2f,
    },
];

const ROOM_WIDTH: f32 = 6.0;
const ROOM_DEPTH: f32 = 5.0;

/// The 3D scene editor.
pub struct ThreeSurface {
    selected: usize,
    playing: bool,
    zoom: f32,
}

impl ThreeSurface {
    pub fn new() -> Self {
        Self {
            selected: 1,
            playing: false,
            zoom: 1.0,
        }
    }

    pub fn render(&mut self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> AnyElement {
        div()
            .flex()
            .h_full()
            .min_h(px(0.0))
            .child(self.tree(theme, cx))
            .child(self.center(theme, cx))
            .child(self.inspector(theme))
            .into_any_element()
    }

    fn tree(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        let mut column = div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .w(px(200.0))
            .h_full()
            .p(theme.space(2))
            .border_r_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .pb(px(2.0))
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child("Scene"),
            );
        for (index, object) in OBJECTS.iter().enumerate() {
            let entity = entity.clone();
            let selected = index == self.selected;
            column = column.child(
                div()
                    .id(object.name)
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(theme.space(2))
                    .px(theme.space(2))
                    .py(px(2.0))
                    .rounded(theme.radius_control())
                    .when(selected, |this| {
                        this.bg(theme.bg()).border_1().border_color(theme.accent())
                    })
                    .text_sm()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.three.selected = index;
                            cx.notify();
                        });
                    })
                    .child(object.name.to_string())
                    .child(
                        div()
                            .text_xs()
                            .text_color(theme.muted())
                            .child(object.kind.to_string()),
                    ),
            );
        }
        column = column
            .child(Inspector::divider(theme))
            .child(
                div()
                    .pt(px(2.0))
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.muted())
                    .child("Assets"),
            )
            .child(
                div()
                    .text_xs()
                    .text_color(theme.muted())
                    .child("furniture.glb · 23 meshes"),
            );
        column
    }

    fn center(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w(px(0.0))
            .h_full()
            .gap(theme.space(2))
            .p(theme.space(3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(div().font_weight(FontWeight::SEMIBOLD).child("living-room"))
                            .child(Badge::new("v12").muted())
                            .child(if self.playing {
                                Badge::new("playing").warn()
                            } else {
                                Badge::new("idle").ok()
                            }),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(4.0))
                            .child(
                                div()
                                    .id("three-focus")
                                    .px(theme.space(2))
                                    .rounded(theme.radius_sm())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.surface())
                                    .text_xs()
                                    .cursor_pointer()
                                    .child("Focus"),
                            )
                            .child(
                                div()
                                    .id("three-snapshot")
                                    .px(theme.space(2))
                                    .rounded(theme.radius_sm())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.surface())
                                    .text_xs()
                                    .cursor_pointer()
                                    .child("Snapshot"),
                            )
                            .child(
                                div()
                                    .id("three-turntable")
                                    .px(theme.space(2))
                                    .rounded(theme.radius_sm())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.surface())
                                    .text_xs()
                                    .cursor_pointer()
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.three.playing = !this.three.playing;
                                        cx.notify();
                                    }))
                                    .child("Turntable"),
                            ),
                    ),
            )
            .child(self.viewport(theme))
            .child(self.timeline(theme))
    }

    fn viewport(&self, theme: &ResolvedTheme) -> impl IntoElement {
        let background = theme.bg();
        let grid = theme.border();
        let floor = theme.surface();
        let accent = theme.accent();
        let selected = self.selected;
        let zoom = self.zoom;
        let objects: Vec<(f32, f32, f32, f32, f32, Hsla, bool)> = OBJECTS
            .iter()
            .enumerate()
            .map(|(index, object)| {
                (
                    object.x,
                    object.z,
                    object.width,
                    object.depth,
                    object.height,
                    Hsla::from(gpui_kit::rgb(object.color)),
                    index == selected,
                )
            })
            .collect();
        let view = gpui_kit::canvas(
            move |bounds, _, _| bounds,
            move |bounds, _, window, _| {
                let scale = 62.0 * zoom;
                let origin = point(
                    bounds.origin.x + bounds.size.width * 0.34,
                    bounds.origin.y + px(120.0),
                );
                let project = |x: f32, y: f32, z: f32| {
                    point(
                        origin.x + px((x - z) * 0.866 * scale),
                        origin.y + px((x + z) * 0.5 * scale - y * scale),
                    )
                };
                // Floor.
                let mut floor_path = PathBuilder::fill();
                floor_path.move_to(project(0.0, 0.0, 0.0));
                floor_path.line_to(project(ROOM_WIDTH, 0.0, 0.0));
                floor_path.line_to(project(ROOM_WIDTH, 0.0, ROOM_DEPTH));
                floor_path.line_to(project(0.0, 0.0, ROOM_DEPTH));
                floor_path.close();
                if let Ok(path) = floor_path.build() {
                    window.paint_path(path, floor);
                }
                // One-metre grid on the floor.
                for step in 1..=5 {
                    let mut line = PathBuilder::stroke(px(1.0));
                    line.move_to(project(step as f32, 0.0, 0.0));
                    line.line_to(project(step as f32, 0.0, ROOM_DEPTH));
                    if let Ok(path) = line.build() {
                        window.paint_path(path, grid);
                    }
                    let mut line = PathBuilder::stroke(px(1.0));
                    line.move_to(project(0.0, 0.0, step as f32));
                    line.line_to(project(ROOM_WIDTH, 0.0, step as f32));
                    if let Ok(path) = line.build() {
                        window.paint_path(path, grid);
                    }
                }
                // Objects, farther ones first.
                let mut ordered = objects.clone();
                ordered.sort_by(|left, right| {
                    (left.0 + left.1)
                        .partial_cmp(&(right.0 + right.1))
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                for (x, z, width, depth, height, color, is_selected) in ordered {
                    let base = if is_selected { accent } else { color };
                    let sides = [
                        (
                            [
                                (x, 0.0, z + depth),
                                (x + width, 0.0, z + depth),
                                (x + width, height, z + depth),
                                (x, height, z + depth),
                            ],
                            Hsla {
                                l: base.l * 0.82,
                                ..base
                            },
                        ),
                        (
                            [
                                (x + width, 0.0, z),
                                (x + width, 0.0, z + depth),
                                (x + width, height, z + depth),
                                (x + width, height, z),
                            ],
                            Hsla {
                                l: base.l * 0.7,
                                ..base
                            },
                        ),
                        (
                            [
                                (x, height, z),
                                (x + width, height, z),
                                (x + width, height, z + depth),
                                (x, height, z + depth),
                            ],
                            base,
                        ),
                    ];
                    for (corners, face_color) in sides {
                        let mut builder = PathBuilder::fill();
                        builder.move_to(project(corners[0].0, corners[0].1, corners[0].2));
                        for corner in corners.iter().skip(1) {
                            builder.line_to(project(corner.0, corner.1, corner.2));
                        }
                        builder.close();
                        if let Ok(path) = builder.build() {
                            window.paint_path(path, face_color);
                        }
                    }
                }
                let _ = background;
            },
        );
        div()
            .relative()
            .flex_1()
            .min_h(px(0.0))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.bg())
            .overflow_hidden()
            .child(view)
    }

    fn timeline(&self, theme: &ResolvedTheme) -> impl IntoElement {
        let tracks = [
            ("Camera", 0.2, 0.6),
            ("Sofa", 0.35, 0.8),
            ("Light", 0.1, 0.45),
        ];
        div()
            .flex()
            .flex_col()
            .gap(px(2.0))
            .h(px(92.0))
            .p(theme.space(2))
            .rounded(theme.radius_control())
            .border_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .text_xs()
                    .text_color(theme.muted())
                    .child("Timeline")
                    .child("0:00 / 0:04"),
            )
            .children(tracks.map(|(name, start, end)| {
                div()
                    .flex()
                    .items_center()
                    .gap(theme.space(2))
                    .text_xs()
                    .child(div().w(px(48.0)).child(name))
                    .child(
                        div()
                            .relative()
                            .flex_1()
                            .h(px(10.0))
                            .rounded(theme.radius_pill())
                            .bg(theme.border())
                            .child(
                                div()
                                    .absolute()
                                    .top(px(2.0))
                                    .left(gpui_kit::relative(start))
                                    .w(gpui_kit::relative(end - start))
                                    .h(px(6.0))
                                    .rounded(theme.radius_pill())
                                    .bg(theme.accent()),
                            ),
                    )
            }))
    }

    fn inspector(&self, theme: &ResolvedTheme) -> impl IntoElement {
        let object = &OBJECTS[self.selected];
        Inspector::column(theme)
            .child(
                Inspector::section(theme, "Object")
                    .child(Inspector::row(theme, "Name", object.name))
                    .child(Inspector::row(theme, "Kind", object.kind))
                    .child(Inspector::field(
                        theme,
                        "Position",
                        &format!("{:.1}, 0, {:.1}", object.x, object.z),
                    ))
                    .child(Inspector::field(
                        theme,
                        "Size",
                        &format!(
                            "{:.1} × {:.1} × {:.1}",
                            object.width, object.depth, object.height
                        ),
                    )),
            )
            .child(
                Inspector::section(theme, "Material")
                    .child(Inspector::row(theme, "Base colour", "#8a6f4d"))
                    .child(Inspector::row(theme, "Roughness", "0.62"))
                    .child(Inspector::row(theme, "Metalness", "0.05")),
            )
            .child(
                Inspector::section(theme, "Light")
                    .child(Inspector::row(theme, "Kind", "area"))
                    .child(Inspector::row(theme, "Intensity", "3.2"))
                    .child(Inspector::row(theme, "Colour", "#fff4e0")),
            )
            .child(
                Inspector::section(theme, "Camera")
                    .child(Inspector::row(theme, "Projection", "isometric"))
                    .child(Inspector::row(theme, "FOV", "32°"))
                    .child(Inspector::row(theme, "Orbit", "45° / 35°")),
            )
    }
}
