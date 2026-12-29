# tools/gen_ribbon_demo.py
"""Generate the Word-like ribbon showcase for demo/index.html.

The generator exists so the markup, the labels and the locale keys come from
one table: a label cannot drift from its key, and a missing translation is a
diff rather than a surprise on the page.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

DEMO = Path(__file__).resolve().parents[1] / "demo"

ICONS: dict[str, str] = {
    "paste": '<rect x="5" y="3" width="14" height="18" rx="2"/><rect x="9" y="1" width="6" height="4" rx="1"/>',
    "cut": '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M7.5 16 18 4M16.5 16 6 4"/>',
    "copy": '<rect x="4" y="4" width="12" height="14" rx="2"/><path d="M8 18h10a2 2 0 0 0 2-2V8"/>',
    "brush": '<path d="M4 20c3 0 3-4 6-4"/><path d="M9 15 19 5l2 2-10 10z"/>',
    "grid": '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/>',
    "picture": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="1.6"/><path d="M3 16l5-4 4 3 3-2 6 5"/>',
    "shapes": '<rect x="3" y="3" width="9" height="9" rx="1"/><circle cx="16.5" cy="15.5" r="5"/>',
    "chart": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 17V9M13 17v-5M18 17V7"/>',
    "link": '<path d="M9 15l6-6"/><path d="M7 13l-1 1a3.5 3.5 0 0 0 5 5l2-2"/><path d="M17 11l1-1a3.5 3.5 0 0 0-5-5l-2 2"/>',
    "comment": '<path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z"/>',
    "shield": '<path d="M12 3l7 3v6c0 5-3 7-7 9-7-9V6z"/>',
    "search": '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
    "replace": '<path d="M4 8h12l-3-3M20 16H8l3 3"/>',
    "ruler": '<rect x="2" y="8" width="20" height="8" rx="1"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/>',
    "gridlines": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
    "book": '<path d="M3 5c3-1 6-1 9 1v13c-3-2-6-2-9-1z"/><path d="M21 5c-3-1-6-1-9 1v13c3-2 6-2 9 1z"/>',
    "layout": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
    "columns": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
    "doc": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    "pen": '<path d="M4 20l1-4 11-11 3 3-11 11z"/>',
    "check": '<path d="M5 12l4 4 9-9"/>',
    "cross": '<path d="M6 6l12 12M18 6L6 18"/>',
    "eye": '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
    "sidebar": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16"/>',
    "zoom": '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4M11 8v6M8 11h6"/>',
    "window": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18"/>',
    "sort": '<path d="M6 5v14M3 8l3-3 3 3M18 19V5M15 16l3 3 3-3"/>',
    "swap": '<path d="M7 4L4 7l3 3M4 7h12a3 3 0 0 1 3 3"/><path d="M17 20l3-3-3-3M20 17H8a3 3 0 0 1-3-3"/>',
    "borders": '<rect x="3" y="3" width="18" height="18" rx="1"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
    "textbox": '<rect x="3" y="6" width="18" height="12" rx="1"/><path d="M10 9h5M12.5 9v6"/>',
    "linenumbers": '<path d="M5 5h2M5 12h2M5 19h2M10 5h11M10 12h11M10 19h11"/>',
    "orientation": '<rect x="7" y="4" width="10" height="16" rx="1"/><path d="M4 9l-1 3 3 1M20 15l1-3-3-1"/>',
    "size": '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M6 9h12M6 15h12"/>',
    "breaks": '<path d="M4 11h16"/><path d="M12 5v3M12 16v3"/>',
    "spacing": '<path d="M4 5h16M4 19h16M12 9v6M9.5 11.5L12 9l2.5 2.5M9.5 12.5L12 15l2.5-2.5"/>',
    "alignstart": '<path d="M4 5h16M4 9h10M4 13h16M4 17h7"/>',
    "aligncenter": '<path d="M4 5h16M7 9h10M4 13h16M9 17h7"/>',
    "alignend": '<path d="M4 5h16M10 9h10M4 13h16M13 17h6"/>',
    "justify": '<path d="M4 5h16M4 9h16M4 13h16M4 17h16"/>',
    "theme": '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    "drop": '<path d="M12 3c4 6 6 8 6 11a6 6 0 0 1-12 0c0-3 2-5 6-11z"/>',
    "lock": '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    "margin": '<rect x="3" y="3" width="18" height="18" rx="1"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
}


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def icon(name: str, large: bool = False) -> str:
    return (
        f'<svg class="ribbon-icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>'
    )


class Keyed:
    """A ribbon label plus the locale key it is stored under."""

    def __init__(self, group: str | None, en: str, zh: str) -> None:
        self.group = group
        self.en = en
        self.zh = zh
        prefix = "components.ribbon" if group is None else f"components.ribbon.{group}"
        self.key = f"{prefix}.{slug(en)}"

    def attr(self) -> str:
        return f'data-i18n="{self.key}"'

    def html(self) -> str:
        return f'<span {self.attr()}>{self.en}</span>'

    def record(self, catalogue: dict[str, tuple[str, str]]) -> None:
        catalogue[self.key] = (self.en, self.zh)


CATALOGUE: dict[str, tuple[str, str]] = {}


def key(group: str | None, en: str, zh: str) -> Keyed:
    item = Keyed(group, en, zh)
    item.record(CATALOGUE)
    return item


def large_button(group: str, en: str, zh: str, icon_name: str, pressed: bool | None = None) -> str:
    label = key(group, en, zh)
    state = "" if pressed is None else f' aria-pressed="{str(pressed).lower()}"'
    return (
        f'<button type="button" class="ribbon-btn ribbon-btn--large"{state}>'
        f"{icon(icon_name, large=True)}<span {label.attr()}>{label.en}</span></button>"
    )


def row_button(group: str, en: str, zh: str, icon_name: str, pressed: bool | None = None) -> str:
    label = key(group, en, zh)
    state = "" if pressed is None else f' aria-pressed="{str(pressed).lower()}"'
    return (
        f'<button type="button" class="ribbon-btn ribbon-btn--row"{state}>'
        f"{icon(icon_name)}<span {label.attr()}>{label.en}</span></button>"
    )


def toggle(
    group: str,
    en: str,
    zh: str,
    glyph: str,
    pressed: bool,
    radio: str | None = None,
) -> str:
    label = key(group, en, zh)
    radio_attr = f' data-radio="{radio}"' if radio else ""
    return (
        f'<button type="button" class="ribbon-btn ribbon-btn--icon" aria-pressed="{str(pressed).lower()}"'
        f'{radio_attr} aria-label="{en}" {label.attr().replace("data-i18n", "data-i18n-aria-label")}>'
        f'<span class="ribbon-glyph" aria-hidden="true">{glyph}</span></button>'
    )


def icon_toggle(group: str, en: str, zh: str, icon_name: str, pressed: bool) -> str:
    label = key(group, en, zh)
    return (
        f'<button type="button" class="ribbon-btn ribbon-btn--icon" aria-pressed="{str(pressed).lower()}"'
        f' aria-label="{en}" {label.attr().replace("data-i18n", "data-i18n-aria-label")}>'
        f"{icon(icon_name)}</button>"
    )


def select(group: str, en: str, zh: str, options: list[str], width: str = "") -> str:
    label = key(group, en, zh)
    style = f' style="min-inline-size:{width}"' if width else ""
    opts = "".join(f"<option>{option}</option>" for option in options)
    return (
        f'<label class="ribbon-control"><span class="ribbon-control__name" {label.attr()}>'
        f"{label.en}</span><select class=\"ribbon-select\"{style}>{opts}</select></label>"
    )


def gallery(group: str, entries: list[tuple[str, str, str, str]]) -> str:
    tiles = []
    for en, zh, sample_style, name_en in entries:
        label = key(group, en, zh)
        tiles.append(
            f'<button type="button" class="ribbon-gallery__tile" aria-pressed="false"'
            f' aria-label="{label.en}"'
            f' {label.attr().replace("data-i18n", "data-i18n-aria-label")}>'
            f'<span class="ribbon-gallery__sample" style="{sample_style}">{name_en}</span>'
            f'<span class="ribbon-gallery__name" {label.attr()}>{label.en}</span></button>'
        )
    return f'<div class="ribbon-gallery" data-gallery>{"".join(tiles)}</div>'


def swatch(group: str, en: str, zh: str, colour: str, pressed: bool = False) -> str:
    label = key(group, en, zh)
    return (
        f'<button type="button" class="ribbon-swatch" style="--ribbon-swatch:{colour}"'
        f' aria-pressed="{str(pressed).lower()}" aria-label="{en}"'
        f' {label.attr().replace("data-i18n", "data-i18n-aria-label")}></button>'
    )


def swatch_bar(group: str, en: str, zh: str, glyph: str, colour: str) -> str:
    label = key(group, en, zh)
    return (
        f'<button type="button" class="ribbon-swatch ribbon-swatch--bar" style="--ribbon-swatch:{colour}"'
        f' aria-label="{en}" {label.attr().replace("data-i18n", "data-i18n-aria-label")}>'
        f'<span class="ribbon-glyph" aria-hidden="true">{glyph}</span>'
        f'<span class="ribbon-bar" aria-hidden="true"></span></button>'
    )


def group(label_en: str, label_zh: str, items: list[str]) -> str:
    label = key("groups", label_en, label_zh)
    return (
        '<div class="ribbon__group">'
        f'<div class="ribbon__items">{"".join(items)}</div>'
        f'<div class="ribbon__label" {label.attr()}>{label.en}</div>'
        "</div>"
    )


def stack(*buttons: str) -> str:
    return f'<div class="ribbon-stack">{"".join(buttons)}</div>'


class Panel:
    def __init__(self, tab_id: str, en: str, zh: str) -> None:
        self.tab_id = tab_id
        self.title = key("tabs", en, zh)
        self.groups: list[str] = []

    def add(self, markup: str) -> "Panel":
        self.groups.append(markup)
        return self

    def tab(self, selected: bool = False) -> str:
        return (
            f'<button type="button" class="ribbon-tab" id="rtab-{self.tab_id}" role="tab"'
            f' aria-selected="{str(selected).lower()}" aria-controls="rpanel-{self.tab_id}"'
            f' {self.title.attr()}>{self.title.en}</button>'
        )

    def panel(self, selected: bool = False) -> str:
        hidden = "" if selected else " hidden"
        return (
            f'<div class="ribbon__tabpanel" id="rpanel-{self.tab_id}" role="tabpanel"'
            f' aria-labelledby="rtab-{self.tab_id}"{hidden}>{"".join(self.groups)}</div>'
        )


home = Panel("home", "Home", "开始")
home.add(
    group(
        "Clipboard",
        "剪贴板",
        [
            large_button("clipboard", "Paste", "粘贴", "paste"),
            stack(
                row_button("clipboard", "Cut", "剪切", "cut"),
                row_button("clipboard", "Copy", "复制", "copy"),
                row_button("clipboard", "Format Painter", "格式刷", "brush"),
            ),
        ],
    )
)
home.add(
    group(
        "Font",
        "字体",
        [
            '<div class="ribbon-tools">'
            + select("font", "Font", "字体", ["Calibri", "Arial", "Times New Roman", "Consolas"], "7rem")
            + select("font", "Size", "字号", ["10", "11", "12", "14", "16", "18", "24"], "3.5rem")
            + "</div>",
            '<div class="ribbon__items">'
            + toggle("font", "Bold", "加粗", "B", True)
            + toggle("font", "Italic", "斜体", "I", False)
            + toggle("font", "Underline", "下划线", "U", False)
            + toggle("font", "Strikethrough", "删除线", "ab", False)
            + toggle("font", "Subscript", "下标", "x₂", False)
            + toggle("font", "Superscript", "上标", "x²", False)
            + swatch_bar("font", "Font Color", "字体颜色", "A", "var(--danger)")
            + swatch_bar("font", "Text Highlight", "突出显示", "ab", "var(--warn)")
            + "</div>",
        ],
    )
)
home.add(
    group(
        "Paragraph",
        "段落",
        [
            '<div class="ribbon__items">'
            + row_button("paragraph", "Bullets", "项目符号", "borders")
            + row_button("paragraph", "Numbering", "编号", "linenumbers")
            + toggle("paragraph", "Decrease Indent", "减少缩进", "⇤", False)
            + toggle("paragraph", "Increase Indent", "增加缩进", "⇥", False)
            + "</div>",
            '<div class="ribbon__items">'
            + icon_toggle("paragraph", "Align Left", "左对齐", "alignstart", True)
            .replace('aria-pressed="true"', 'aria-pressed="true" data-radio="align"')
            + icon_toggle("paragraph", "Center", "居中", "aligncenter", False).replace(
                'aria-pressed="false"', 'aria-pressed="false" data-radio="align"'
            )
            + icon_toggle("paragraph", "Align Right", "右对齐", "alignend", False).replace(
                'aria-pressed="false"', 'aria-pressed="false" data-radio="align"'
            )
            + icon_toggle("paragraph", "Justify", "两端对齐", "justify", False).replace(
                'aria-pressed="false"', 'aria-pressed="false" data-radio="align"'
            )
            + toggle("paragraph", "Line Spacing", "行距", "↕", False)
            + "</div>",
        ],
    )
)
home.add(
    group(
        "Styles",
        "样式",
        [
            gallery(
                "styles",
                [
                    ("Normal", "正文", "font-size:0.75rem", "AaBbCc"),
                    ("No Spacing", "无间隔", "font-size:0.7rem", "AaBbCc"),
                    ("Heading 1", "标题 1", "font-size:0.75rem;font-weight:700", "Heading 1"),
                    ("Title", "题目", "font-size:0.62rem;font-weight:700", "Title"),
                ],
            )
        ],
    )
)
home.add(
    group(
        "Editing",
        "编辑",
        [
            stack(
                row_button("editing", "Find", "查找", "search"),
                row_button("editing", "Replace", "替换", "replace"),
                row_button("editing", "Select", "选择", "borders"),
            )
        ],
    )
)

insert = Panel("insert", "Insert", "插入")
insert.add(
    group(
        "Pages",
        "页面",
        [
            stack(
                row_button("pages", "Cover Page", "封面", "doc"),
                row_button("pages", "Blank Page", "空白页", "doc"),
                row_button("pages", "Page Break", "分页符", "breaks"),
            )
        ],
    )
)
insert.add(group("Tables", "表格", [large_button("tables", "Table", "表格", "grid")]))
insert.add(
    group(
        "Illustrations",
        "插图",
        [
            large_button("illustrations", "Pictures", "图片", "picture"),
            stack(
                row_button("illustrations", "Shapes", "形状", "shapes"),
                row_button("illustrations", "Chart", "图表", "chart"),
                row_button("illustrations", "Icons", "图标", "theme"),
            ),
        ],
    )
)
insert.add(
    group(
        "Links",
        "链接",
        [
            large_button("links", "Link", "链接", "link"),
            stack(
                row_button("links", "Bookmark", "书签", "drop"),
                row_button("links", "Cross-reference", "交叉引用", "swap"),
            ),
        ],
    )
)
insert.add(
    group(
        "HeaderFooter",
        "页眉页脚",
        [
            stack(
                row_button("headerfooter", "Header", "页眉", "layout"),
                row_button("headerfooter", "Footer", "页脚", "layout"),
                row_button("headerfooter", "Page Number", "页码", "linenumbers"),
            )
        ],
    )
)
insert.add(
    group(
        "Text",
        "文本",
        [
            large_button("text", "Text Box", "文本框", "textbox"),
            stack(
                row_button("text", "Quick Parts", "文档部件", "doc"),
                row_button("text", "WordArt", "艺术字", "pen"),
                row_button("text", "Signature Line", "签名行", "pen"),
            ),
        ],
    )
)
insert.add(
    group(
        "Symbols",
        "符号",
        [
            large_button("symbols", "Equation", "公式", "spacing"),
            stack(
                row_button("symbols", "Symbol", "符号", "shapes"),
                row_button("symbols", "Emoji", "表情", "theme"),
            ),
        ],
    )
)

design = Panel("design", "Design", "设计")
design.add(
    group(
        "Themes",
        "主题",
        [
            gallery(
                "themes",
                [
                    ("Office", "Office", "color:var(--accent)", "AaBbCc"),
                    ("Facet", "Facet", "color:var(--ok)", "AaBbCc"),
                    ("Ion", "Ion", "color:var(--warn)", "AaBbCc"),
                    ("Slice", "Slice", "color:var(--danger)", "AaBbCc"),
                ],
            )
        ],
    )
)
design.add(
    group(
        "DocumentFormatting",
        "文档格式",
        [
            '<div class="ribbon-tools">'
            + select("documentformatting", "Colors", "颜色", ["Office", "Blue", "Green", "Red"], "5.5rem")
            + select("documentformatting", "Fonts", "字体", ["Calibri Light", "Arial", "Georgia"], "6.5rem")
            + "</div>",
            stack(
                select("documentformatting", "Paragraph Spacing", "段落间距", ["Tight", "Normal", "Loose"], "6rem")
                + row_button("documentformatting", "Effects", "效果", "theme")
                + row_button("documentformatting", "Set as Default", "设为默认", "check")
            ),
        ],
    )
)
design.add(
    group(
        "PageBackground",
        "页面背景",
        [
            stack(
                row_button("pagebackground", "Watermark", "水印", "drop"),
                row_button("pagebackground", "Page Color", "页面颜色", "theme"),
                row_button("pagebackground", "Page Borders", "页面边框", "borders"),
            )
        ],
    )
)

layout = Panel("layout", "Layout", "布局")
layout.add(
    group(
        "PageSetup",
        "页面设置",
        [
            '<div class="ribbon-tools">'
            + select("pagesetup", "Margins", "页边距", ["Normal", "Narrow", "Wide"], "5rem")
            + select("pagesetup", "Orientation", "方向", ["Portrait", "Landscape"], "5.5rem")
            + select("pagesetup", "Size", "大小", ["A4", "Letter", "A5"], "4.5rem")
            + "</div>",
            '<div class="ribbon__items">'
            + row_button("pagesetup", "Columns", "分栏", "columns")
            + row_button("pagesetup", "Breaks", "分隔符", "breaks")
            + row_button("pagesetup", "Line Numbers", "行号", "linenumbers")
            + row_button("pagesetup", "Hyphenation", "断字", "swap")
            + "</div>",
        ],
    )
)
layout.add(
    group(
        "IndentSpacing",
        "缩进与间距",
        [
            '<div class="ribbon-tools">'
            + select("indentspacing", "Left", "左", ["0 cm", "0.5 cm", "1 cm"], "4.5rem")
            + select("indentspacing", "Right", "右", ["0 cm", "0.5 cm", "1 cm"], "4.5rem")
            + select("indentspacing", "Before", "段前", ["0 pt", "6 pt", "12 pt"], "4.5rem")
            + select("indentspacing", "After", "段后", ["0 pt", "6 pt", "12 pt"], "4.5rem")
            + "</div>",
        ],
    )
)
layout.add(
    group(
        "Arrange",
        "排列",
        [
            stack(
                row_button("arrange", "Position", "位置", "margin"),
                row_button("arrange", "Wrap Text", "环绕文字", "swap"),
                row_button("arrange", "Group", "组合", "shapes"),
            ),
            stack(
                icon_toggle("arrange", "Align Objects", "对齐对象", "alignstart", False),
                icon_toggle("arrange", "Rotate", "旋转", "orientation", False),
            ),
        ],
    )
)

review = Panel("review", "Review", "审阅")
review.add(
    group(
        "Proofing",
        "校对",
        [
            large_button("proofing", "Spelling", "拼写检查", "check"),
            stack(
                row_button("proofing", "Thesaurus", "同义词", "book"),
                row_button("proofing", "Word Count", "字数统计", "linenumbers"),
            ),
        ],
    )
)
review.add(
    group(
        "Comments",
        "批注",
        [
            large_button("comments", "New Comment", "新建批注", "comment"),
            stack(
                row_button("comments", "Delete Comment", "删除批注", "cross"),
                row_button("comments", "Show Comments", "显示批注", "eye"),
                icon_toggle("comments", "Markup", "修订标记", "borders", False),
            ),
        ],
    )
)
review.add(
    group(
        "Tracking",
        "修订",
        [
            large_button("tracking", "Track Changes", "修订", "pen", pressed=False),
            stack(
                row_button("tracking", "Accept", "接受", "check"),
                row_button("tracking", "Reject", "拒绝", "cross"),
                row_button("tracking", "Reviewing Pane", "审阅窗格", "sidebar"),
            ),
        ],
    )
)
review.add(
    group(
        "Compare",
        "比较",
        [
            large_button("compare", "Compare", "比较", "copy"),
            stack(
                row_button("compare", "Combine", "合并", "swap"),
                row_button("compare", "Show Source", "显示源", "doc"),
            ),
        ],
    )
)
review.add(
    group(
        "Protect",
        "保护",
        [
            large_button("protect", "Restrict Editing", "限制编辑", "lock"),
            stack(
                icon_toggle("protect", "Read Only", "只读", "lock", False),
                row_button("protect", "Protect Document", "保护文档", "shield"),
            ),
        ],
    )
)

view = Panel("view", "View", "视图")
view.add(
    group(
        "Views",
        "视图模式",
        [
            large_button("views", "Read Mode", "阅读模式", "book"),
            stack(
                icon_toggle("views", "Print Layout", "页面视图", "layout", True).replace(
                    'data-i18n-aria-label="components.ribbon.views.print_layout"',
                    'data-i18n-aria-label="components.ribbon.views.print_layout" data-radio="view"',
                ),
                icon_toggle("views", "Web Layout", "Web 版式", "window", False).replace(
                    'aria-pressed="false"', 'aria-pressed="false" data-radio="view"'
                ),
                icon_toggle("views", "Outline", "大纲", "linenumbers", False).replace(
                    'aria-pressed="false"', 'aria-pressed="false" data-radio="view"'
                ),
            ),
        ],
    )
)
view.add(
    group(
        "Show",
        "显示",
        [
            stack(
                icon_toggle("show", "Ruler", "标尺", "ruler", False),
                icon_toggle("show", "Gridlines", "网格线", "gridlines", False),
                icon_toggle("show", "Navigation Pane", "导航窗格", "sidebar", False),
            )
        ],
    )
)
view.add(
    group(
        "Zoom",
        "缩放",
        [
            large_button("zoom", "Zoom", "缩放", "zoom"),
            stack(
                row_button("zoom", "100%", "100%", "size"),
                row_button("zoom", "One Page", "单页", "doc"),
                row_button("zoom", "Page Width", "页宽", "columns"),
            ),
        ],
    )
)
view.add(
    group(
        "Window",
        "窗口",
        [
            stack(
                row_button("window", "New Window", "新建窗口", "window"),
                row_button("window", "Arrange All", "全部重排", "grid"),
                row_button("window", "Split", "拆分", "columns"),
            )
        ],
    )
)
view.add(
    group(
        "Macros",
        "宏",
        [large_button("macros", "Macros", "宏", "swap")],
    )
)

PANELS = [home, insert, design, layout, review, view]

ribbon_tabs = key("ribbon", "Ribbon tabs", "功能区域")
ribbon_title = key("ribbon", "Ribbon", "功能区")
ribbon_desc = key(
    None,
    "Word-style command ribbon: tabs, grouped commands, large and small buttons.",
    "仿 Word 的功能区：选项卡、分组命令、大小按钮混排。",
)

markup = f'''      <section class="card">
        <div class="card__head"><h2 {ribbon_title.attr()}>{ribbon_title.en}</h2><span class="badge">New</span></div>
        <p class="small muted" {ribbon_desc.attr()}>{ribbon_desc.en}</p>
        <div class="ribbon" data-ribbon style="margin-block-start: var(--space-3)">
          <div class="ribbon-strip" role="tablist" aria-label="Ribbon tabs" data-i18n-aria-label="{ribbon_tabs.key}">
            {"".join(panel.tab(index == 0) for index, panel in enumerate(PANELS))}
          </div>
          <div class="ribbon__body">
            {"".join(panel.panel(index == 0) for index, panel in enumerate(PANELS))}
          </div>
        </div>
        <p class="small muted" style="margin-block-start: var(--space-2)" data-i18n="components.ribbon.note">Tabs switch panels; toggles keep aria-pressed; selects stay native.</p>
      </section>

'''

index_path = DEMO / "index.html"
text = index_path.read_text(encoding="utf-8")
ribbon_at = text.find("data-ribbon")
start = text.rfind('      <section class="card">', 0, ribbon_at)
end = text.find('      <section class="card">\n        <div class="card__head"><h2>Workspace shell</h2>')
if start == -1 or end == -1:
    raise SystemExit("ribbon section not found")
text = text[:start] + markup + text[end:]
index_path.write_text(text, encoding="utf-8", newline="\n")

CATALOGUE["components.ribbon.note"] = (
    "Tabs switch panels; toggles keep aria-pressed; selects stay native.",
    "选项卡切换面板；切换按钮用 aria-pressed 表示状态；下拉仍用原生控件。",
)

for path in sorted((DEMO / "locales").glob("*.json")):
    data = json.loads(path.read_text(encoding="utf-8"))
    # Drop ribbon keys an earlier edition introduced: the catalogue here is the
    # only source, so a removed control leaves no orphan string behind.
    for existing in [name for name in data if name.startswith("components.ribbon.")]:
        if existing not in CATALOGUE:
            del data[existing]
    for name, (en, zh) in CATALOGUE.items():
        data[name] = zh if path.stem == "zh-CN" else en
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

print(f"ribbon markup written, {len(CATALOGUE)} keys")
