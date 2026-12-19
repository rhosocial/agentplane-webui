// demo/chat/scenarios/article/article-data.js
// Content for the article-editing demo: article metadata, the seeded version
// history, and the prepared rewrite / shorten / translation variants the
// suggestion engine can use. Document text keeps the article's own language;
// only the interface goes through the locale catalogues.

export const ARTICLE_DATA = Object.freeze({
  id: "art-2026-0417",
  title: "The Quiet Web",
  slug: "the-quiet-web",
  locale: "en",
  translationLocale: "zh-CN",
  status: "draft",
  version: 3,
  summary: "Why a multilingual design system starts with tokens, not pages.",
  tags: ["design systems", "i18n", "accessibility"],
  updatedAt: "2026-12-19T09:42:00Z",
  history: [
    { version: 3, key: "article.history.metadata", at: "2026-12-19T09:42:00Z" },
    { version: 2, key: "article.history.headings", at: "2026-12-18T16:10:00Z" },
    { version: 1, key: "article.history.initial", at: "2026-12-18T15:02:00Z" },
  ],
  variants: {
    "b-1-1": {
      rewrite:
        "Interface copy usually fails quietly. The button keeps its label and the form " +
        "keeps its fields, yet the page stops making sense as soon as it is read in " +
        "another language or at another zoom level. The fix is rarely a better " +
        "sentence: it is a layout that expects the sentence to change.",
      shorten:
        "Interface copy fails quietly: in another language or at another zoom level, " +
        "the page stops making sense. The fix is a layout that expects the sentence " +
        "to change.",
    },
    "b-1-2": {
      rewrite:
        "Design tokens are where this shows first. A spacing scale built for Latin " +
        "word lengths collapses under German compounds, and a button fixed to the " +
        "width of 'Save' clips 'Enregistrer'. Tokens that describe relationships " +
        "instead of measurements survive the swap.",
      shorten:
        "Design tokens show this first: spacing built for Latin collapses under " +
        "German compounds, and a button sized for 'Save' clips 'Enregistrer'. Tokens " +
        "that describe relationships survive.",
    },
    "b-2-1": {
      rewrite:
        "Every color, radius and gap should come from a single named value. When the " +
        "theme changes, components should not notice: they consume semantics " +
        "(--surface, --danger), never raw hex. That is what makes a design system " +
        "portable across products and directions.",
      shorten:
        "Every color, radius and gap should come from one named value. Components " +
        "consume semantics, never raw hex, so a theme can change without touching them.",
    },
    "b-2-2": {
      rewrite:
        "Logical properties belong to the same discipline. margin-inline-start " +
        "mirrors in right-to-left layouts without a single override, whereas " +
        "margin-left would need every rule repeated. The discipline costs little; " +
        "skipping it costs a second stylesheet.",
      shorten:
        "Logical properties follow the same discipline: margin-inline-start mirrors " +
        "in right-to-left layouts with no override, while margin-left would repeat " +
        "every rule.",
    },
    "b-3-1": {
      rewrite:
        "Arabic and Hebrew ask not for a different design but for a mirrored one. " +
        "Navigation moves to the other edge, chevrons point the other way, and " +
        "numbers remain left-to-right inside the sentence. A page that respects " +
        "direction can ship from one template in Cairo and in São Paulo.",
      shorten:
        "Arabic and Hebrew need a mirrored design, not a different one: navigation " +
        "and chevrons flip, numbers stay left-to-right. One template can then ship " +
        "in Cairo and São Paulo.",
    },
    "b-3-2": {
      rewrite:
        "Content is messier than chrome: a single paragraph may mix 中文, العربية " +
        "and a URL like https://example.com/path. Declare the document language, put " +
        'dir="auto" on user content, and wrap the fragments in <bdi> so that a ' +
        "stray comma cannot reorder the line.",
      shorten:
        "Content is messier than chrome: it may mix 中文, العربية and URLs. Declare " +
        'the language, use dir="auto", and wrap fragments in <bdi>.',
    },
    "b-4-1": {
      rewrite:
        "Screenshots catch overflow, not a missing accessible name. Pair every " +
        "visual check with a structural one: the button has a name, the dialog " +
        "returns focus, the live region announces once. Accessibility is not a " +
        "layer painted on at the end; it is the same discipline as direction, " +
        "applied to a different reader.",
      shorten:
        "Screenshots catch overflow, not a missing accessible name. Pair visual " +
        "checks with structural ones: named buttons, focus return, one " +
        "announcement. Accessibility is direction applied to a different reader.",
    },
    "b-4-2": {
      rewrite:
        "None of this is glamorous. It is quiet work: it lets a page be read by " +
        "someone you will never meet, on a device you will never hold, in a " +
        "language you do not speak. That is what a shared web is for.",
      shorten:
        "None of this is glamorous. It is quiet work that lets a stranger read your " +
        "page on an unknown device in an unknown language. That is what a shared " +
        "web is for.",
    },
  },
  translations: {
    "b-1-1":
      "大多数界面文案是悄悄失效的。按钮还留着标签，表单还留着字段，可一旦换一种语言、" +
      "换一个缩放比例，页面就读不通了。解决办法很少是更好的句子，而是能预见句子会变的布局。",
    "b-1-2":
      "设计令牌是最先暴露问题的地方。按拉丁词长设计的间距，在德语复合词面前会塌掉；" +
      "按“保存”宽度固定的按钮，会把“Enregistrer”裁掉。描述关系而非尺寸的令牌，才能经得起换语言。",
    "b-2-1":
      "每个颜色、圆角和间距都应来自一个具名值。主题切换时，组件不应察觉：它们消费的是语义" +
      "（--surface、--danger），而不是原始色值。这正是设计系统能跨产品、跨方向移植的原因。",
    "b-2-2":
      "逻辑属性属于同一种纪律。margin-inline-start 在从右到左的布局中自动镜像，无需任何覆盖；" +
      "而 margin-left 需要把每条规则重写一遍。遵守纪律的代价很小，跳过它的代价是第二套样式表。",
    "b-3-1":
      "阿拉伯语和希伯来语需要的不是另一套设计，而是镜像的设计。导航移到另一侧，箭头转向，" +
      "数字在句中仍保持从左到右。尊重方向的页面，可以用同一套模板在开罗和圣保罗发布。",
    "b-3-2":
      "内容比界面更复杂。一个段落里可能引用中文、العربية，或嵌入像 https://example.com/path " +
      "这样的网址。声明文档语言，对用户内容设置 dir=\"auto\"，并用 <bdi> 包住片段，" +
      "这样一个多余的逗号就不会打乱整行。",
    "b-4-1":
      "截图能发现溢出，却发现不了缺失的可访问名称。每个视觉检查都要配一个结构检查：" +
      "按钮有名称、对话框会归还焦点、实时区域只播报一次。可访问性不是最后刷上去的一层，" +
      "而是与方向相同的纪律，只是面向另一种读者。",
    "b-4-2":
      "这些都不光鲜。正是这种安静的工作，让一个你永远不会遇见的人，" +
      "在一台你永远不会拿到的设备上，用一种你不会说的语言，读懂你的页面。这就是共享网络的意义。",
  },
});
