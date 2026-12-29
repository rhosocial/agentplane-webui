// gpui/crates/rhosocial-webui-demo/src/scenes/copilot/cad.rs
//
// Native counterpart of chat-copilot-cad.html: a vector floor plan painted
// with GPUI's canvas, plus the layer, entity and property tabs of the demo.
// Coordinates are millimetres and are scaled to pixels when painted.

use gpui_kit::prelude::*;
use gpui_kit::{
    AnyElement, Bounds, Context, FontWeight, Styled, div, point, px, quad, size, transparent_black,
};
use rhosocial_webui_gpui::components::Badge;
use rhosocial_webui_gpui::theme::ResolvedTheme;

use super::CopilotScene;
use super::inspector::Inspector;

/// One drawn segment.
struct CadWall {
    id: &'static str,
    layer: &'static str,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    thickness: f32,
}

impl CadWall {
    const fn new(
        id: &'static str,
        layer: &'static str,
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        thickness: f32,
    ) -> Self {
        Self {
            id,
            layer,
            x1,
            y1,
            x2,
            y2,
            thickness,
        }
    }

    /// The axis-aligned rectangle this segment paints, in millimetres.
    fn rectangle(&self) -> (f32, f32, f32, f32) {
        if self.y1 == self.y2 {
            (
                self.x1.min(self.x2),
                self.y1 - self.thickness / 2.0,
                (self.x2 - self.x1).abs(),
                self.thickness,
            )
        } else {
            (
                self.x1 - self.thickness / 2.0,
                self.y1.min(self.y2),
                self.thickness,
                (self.y2 - self.y1).abs(),
            )
        }
    }

    fn length_mm(&self) -> f32 {
        ((self.x2 - self.x1).powi(2) + (self.y2 - self.y1).powi(2)).sqrt()
    }
}

const GROUND: [CadWall; 12] = [
    CadWall::new("wall-outer-n", "walls", 0.0, 0.0, 10000.0, 0.0, 200.0),
    CadWall::new(
        "wall-outer-e",
        "walls",
        10000.0,
        0.0,
        10000.0,
        8000.0,
        200.0,
    ),
    CadWall::new("wall-outer-s", "walls", 10000.0, 8000.0, 0.0, 8000.0, 200.0),
    CadWall::new("wall-outer-w", "walls", 0.0, 8000.0, 0.0, 0.0, 200.0),
    CadWall::new("wall-spine", "walls", 6000.0, 0.0, 6000.0, 4500.0, 150.0),
    CadWall::new("wall-hall", "walls", 0.0, 4500.0, 6000.0, 4500.0, 150.0),
    CadWall::new(
        "wall-bedroom",
        "walls",
        3500.0,
        4500.0,
        3500.0,
        8000.0,
        150.0,
    ),
    CadWall::new("wall-bath", "walls", 6000.0, 2500.0, 10000.0, 2500.0, 120.0),
    CadWall::new("window-living", "openings", 1500.0, 0.0, 4000.0, 0.0, 60.0),
    CadWall::new(
        "window-study",
        "openings",
        10000.0,
        1200.0,
        10000.0,
        3000.0,
        60.0,
    ),
    CadWall::new(
        "door-entry",
        "openings",
        7500.0,
        8000.0,
        8400.0,
        8000.0,
        60.0,
    ),
    CadWall::new(
        "dim-north",
        "dimensions",
        0.0,
        -400.0,
        10000.0,
        -400.0,
        20.0,
    ),
];

const FIRST: [CadWall; 6] = [
    CadWall::new("wall-outer-n", "walls", 0.0, 0.0, 10000.0, 0.0, 200.0),
    CadWall::new(
        "wall-outer-e",
        "walls",
        10000.0,
        0.0,
        10000.0,
        8000.0,
        200.0,
    ),
    CadWall::new("wall-outer-s", "walls", 10000.0, 8000.0, 0.0, 8000.0, 200.0),
    CadWall::new("wall-outer-w", "walls", 0.0, 8000.0, 0.0, 0.0, 200.0),
    CadWall::new("wall-suite", "walls", 5000.0, 0.0, 5000.0, 8000.0, 150.0),
    CadWall::new(
        "dim-north",
        "dimensions",
        0.0,
        -400.0,
        10000.0,
        -400.0,
        20.0,
    ),
];

const FLOORS: [(&str, &[CadWall]); 2] = [("Ground", &GROUND), ("First", &FIRST)];

const LAYERS: [(&str, &str); 3] = [
    ("walls", "Walls"),
    ("openings", "Openings"),
    ("dimensions", "Dimensions"),
];

/// The CAD work surface.
pub struct CadSurface {
    tab: usize,
    floor: usize,
    zoom: f32,
    selected: Option<usize>,
    hidden_layers: Vec<&'static str>,
}

impl CadSurface {
    pub fn new() -> Self {
        Self {
            tab: 0,
            floor: 0,
            zoom: 1.0,
            selected: Some(0),
            hidden_layers: Vec::new(),
        }
    }

    fn walls(&self) -> &'static [CadWall] {
        FLOORS[self.floor].1
    }

    fn visible(&self, wall: &CadWall) -> bool {
        !self.hidden_layers.contains(&wall.layer)
    }

    pub fn render(&mut self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> AnyElement {
        div()
            .flex()
            .h_full()
            .min_h(px(0.0))
            .child(self.rail(theme, cx))
            .child(self.stage(theme, cx))
            .into_any_element()
    }

    fn rail(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let tabs = ["Layers", "Entities", "Properties"];
        let mut tab_row = div().flex().items_center().gap(px(4.0));
        for (index, label) in tabs.iter().enumerate() {
            let entity = cx.entity();
            let active = index == self.tab;
            tab_row = tab_row.child(
                div()
                    .id(("cad-tab", index))
                    .px(theme.space(2))
                    .py(px(2.0))
                    .rounded(theme.radius_control())
                    .when(active, |this| {
                        this.bg(theme.bg())
                            .border_1()
                            .border_color(theme.border())
                            .font_weight(FontWeight::SEMIBOLD)
                    })
                    .text_xs()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.cad.tab = index;
                            cx.notify();
                        });
                    })
                    .child((*label).to_string()),
            );
        }
        div()
            .flex()
            .flex_col()
            .gap(theme.space(2))
            .w(px(220.0))
            .h_full()
            .p(theme.space(2))
            .border_r_1()
            .border_color(theme.border())
            .bg(theme.surface())
            .child(tab_row)
            .child(match self.tab {
                0 => self.layers(theme, cx).into_any_element(),
                1 => self.entities(theme, cx).into_any_element(),
                _ => self.properties(theme, cx).into_any_element(),
            })
    }

    fn layers(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        let mut column = div().flex().flex_col().gap(px(2.0));
        for (id, label) in LAYERS {
            let entity = entity.clone();
            let visible = !self.hidden_layers.contains(&id);
            let count = self.walls().iter().filter(|wall| wall.layer == id).count();
            column = column.child(
                div()
                    .id(id)
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(theme.space(2))
                    .px(theme.space(2))
                    .py(px(2.0))
                    .rounded(theme.radius_control())
                    .text_sm()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            if let Some(index) =
                                this.cad.hidden_layers.iter().position(|layer| *layer == id)
                            {
                                this.cad.hidden_layers.remove(index);
                            } else {
                                this.cad.hidden_layers.push(id);
                            }
                            cx.notify();
                        });
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(theme.space(2))
                            .child(div().text_color(theme.muted()).child(if visible {
                                "◉"
                            } else {
                                "○"
                            }))
                            .child(label.to_string()),
                    )
                    .child(Badge::new(format!("{count}")).muted()),
            );
        }
        column
    }

    fn entities(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        let mut column = div().flex().flex_col().gap(px(2.0));
        for (index, wall) in self.walls().iter().enumerate() {
            let entity = entity.clone();
            let selected = self.selected == Some(index);
            column = column.child(
                div()
                    .id(wall.id)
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
                    .text_xs()
                    .cursor_pointer()
                    .on_click(move |_, _, cx| {
                        entity.update(cx, |this, cx| {
                            this.cad.selected = Some(index);
                            cx.notify();
                        });
                    })
                    .child(wall.id.to_string())
                    .child(
                        div()
                            .text_color(theme.muted())
                            .child(format!("{:.0} mm", wall.length_mm())),
                    ),
            );
        }
        column
    }

    fn properties(
        &self,
        theme: &ResolvedTheme,
        _cx: &mut Context<CopilotScene>,
    ) -> impl IntoElement {
        let wall = self.selected.and_then(|index| self.walls().get(index));
        let mut column = Inspector::column(theme);
        if let Some(wall) = wall {
            column = column
                .child(
                    Inspector::section(theme, "Entity").child(Inspector::row(theme, "Id", wall.id)),
                )
                .child(Inspector::row(theme, "Layer", wall.layer))
                .child(Inspector::row(
                    theme,
                    "Length",
                    &format!("{:.0} mm", wall.length_mm()),
                ))
                .child(Inspector::row(
                    theme,
                    "Thickness",
                    &format!("{:.0} mm", wall.thickness),
                ))
                .child(Inspector::field(
                    theme,
                    "Start",
                    &format!("{:.0}, {:.0}", wall.x1, wall.y1),
                ))
                .child(Inspector::field(
                    theme,
                    "End",
                    &format!("{:.0}, {:.0}", wall.x2, wall.y2),
                ));
        } else {
            column = column.child(
                div()
                    .text_sm()
                    .text_color(theme.muted())
                    .child("Select an entity to inspect it."),
            );
        }
        column
    }

    fn stage(&self, theme: &ResolvedTheme, cx: &mut Context<CopilotScene>) -> impl IntoElement {
        let entity = cx.entity();
        let zoom = self.zoom;
        let selected = self.selected;
        let walls: Vec<(f32, f32, f32, f32, &'static str, bool)> = self
            .walls()
            .iter()
            .enumerate()
            .filter(|(_, wall)| self.visible(wall))
            .map(|(index, wall)| {
                let (x, y, width, height) = wall.rectangle();
                (x, y, width, height, wall.layer, selected == Some(index))
            })
            .collect();
        let surface = theme.surface();
        let border = theme.border();
        let accent = theme.accent();
        let muted = theme.muted();
        let scale = 0.045 * zoom;
        let entity_count = walls.len();

        let plan = gpui_kit::canvas(
            move |bounds, _, _| bounds,
            move |bounds, _, window, _| {
                let origin = bounds.origin;
                // The floor slab.
                window.paint_quad(quad(
                    Bounds {
                        origin: origin + point(px(0.0), px(0.0)),
                        size: size(px(10000.0 * scale), px(8000.0 * scale)),
                    },
                    px(0.0),
                    surface,
                    px(0.0),
                    transparent_black(),
                    Default::default(),
                ));
                for (x, y, width, height, layer, is_selected) in walls.iter() {
                    let color = if *is_selected {
                        accent
                    } else if *layer == "openings" {
                        muted
                    } else if *layer == "dimensions" {
                        border
                    } else {
                        border
                    };
                    window.paint_quad(quad(
                        Bounds {
                            origin: origin + point(px(*x * scale), px(*y * scale)),
                            size: size(px(*width * scale), px(*height * scale)),
                        },
                        px(0.0),
                        color,
                        px(0.0),
                        transparent_black(),
                        Default::default(),
                    ));
                }
            },
        );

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
                            .child(
                                div()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child("three-bedroom"),
                            )
                            .child(Badge::new("v7").muted())
                            .child(Badge::new("mm"))
                            .child(Badge::new("architectural").muted()),
                    )
                    .child(div().flex().items_center().gap(px(4.0)).children(
                        FLOORS.iter().enumerate().map(|(index, (label, _))| {
                            let entity = entity.clone();
                            let active = index == self.floor;
                            div()
                                .id(("floor", index))
                                .px(theme.space(2))
                                .py(px(1.0))
                                .rounded(theme.radius_pill())
                                .border_1()
                                .border_color(if active {
                                    theme.accent()
                                } else {
                                    theme.border()
                                })
                                .bg(if active { theme.accent() } else { theme.bg() })
                                .text_color(if active {
                                    theme.on_accent()
                                } else {
                                    theme.text()
                                })
                                .text_xs()
                                .cursor_pointer()
                                .on_click(move |_, _, cx| {
                                    entity.update(cx, |this, cx| {
                                        this.cad.floor = index;
                                        this.cad.selected = None;
                                        cx.notify();
                                    });
                                })
                                .child((*label).to_string())
                        }),
                    )),
            )
            .child(
                div()
                    .relative()
                    .flex_1()
                    .min_h(px(0.0))
                    .rounded(theme.radius_control())
                    .border_1()
                    .border_color(theme.border())
                    .bg(theme.bg())
                    .child(plan)
                    .child(
                        div()
                            .absolute()
                            .top(theme.space(2))
                            .right(theme.space(2))
                            .flex()
                            .items_center()
                            .gap(px(4.0))
                            .child(
                                div()
                                    .id("cad-zoom-out")
                                    .px(theme.space(2))
                                    .rounded(theme.radius_sm())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.surface())
                                    .text_xs()
                                    .cursor_pointer()
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.cad.zoom = (this.cad.zoom - 0.2).max(0.4);
                                        cx.notify();
                                    }))
                                    .child("−"),
                            )
                            .child(
                                div()
                                    .id("cad-zoom-in")
                                    .px(theme.space(2))
                                    .rounded(theme.radius_sm())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.surface())
                                    .text_xs()
                                    .cursor_pointer()
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.cad.zoom = (this.cad.zoom + 0.2).min(3.0);
                                        cx.notify();
                                    }))
                                    .child("+"),
                            )
                            .child(
                                div()
                                    .id("cad-fit")
                                    .px(theme.space(2))
                                    .rounded(theme.radius_sm())
                                    .border_1()
                                    .border_color(theme.border())
                                    .bg(theme.surface())
                                    .text_xs()
                                    .cursor_pointer()
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.cad.zoom = 1.0;
                                        cx.notify();
                                    }))
                                    .child("Fit"),
                            ),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .text_xs()
                    .text_color(theme.muted())
                    .child(format!(
                        "{} entities · {} layers · zoom {:.1}×",
                        entity_count,
                        LAYERS.len(),
                        zoom
                    ))
                    .child("Click an entity in the rail to highlight it"),
            )
    }
}
