// src/rhosocial/webui/static/js/markdown.js
// A deliberately small Markdown renderer that returns DOM nodes, never HTML
// strings: fenced code blocks, paragraphs, inline code, strong text and
// http(s) links. Anything else stays literal text. Model output is untrusted,
// so there is no raw-HTML path here at all.
//
// Usage:
//   element.append(WebUiMarkdown.render(text));

export class WebUiMarkdown {
  static FENCE = /```(?<language>[\w-]*)\n(?<code>[\s\S]*?)```/g;
  static INLINE = /`(?<code>[^`]+)`|\*\*(?<strong>[^*]+)\*\*|\[(?<label>[^\]]+)\]\((?<href>https?:\/\/[^)\s]+)\)/g;

  static render(text) {
    const fragment = document.createDocumentFragment();
    const source = String(text ?? "");
    let index = 0;
    for (const match of source.matchAll(WebUiMarkdown.FENCE)) {
      WebUiMarkdown.blocks(source.slice(index, match.index), fragment);
      fragment.append(WebUiMarkdown.code(match.groups.language, match.groups.code));
      index = match.index + match[0].length;
    }
    WebUiMarkdown.blocks(source.slice(index), fragment);
    return fragment;
  }

  static blocks(text, parent) {
    for (const block of text.split(/\n{2,}/)) {
      const trimmed = block.trim();
      if (!trimmed) continue;
      const paragraph = document.createElement("p");
      WebUiMarkdown.inline(trimmed, paragraph);
      parent.append(paragraph);
    }
  }

  static inline(text, parent) {
    let index = 0;
    for (const match of text.matchAll(WebUiMarkdown.INLINE)) {
      parent.append(document.createTextNode(text.slice(index, match.index)));
      const { code, strong, label, href } = match.groups;
      if (code !== undefined) {
        const element = document.createElement("code");
        element.textContent = code;
        parent.append(element);
      } else if (strong !== undefined) {
        const element = document.createElement("strong");
        element.textContent = strong;
        parent.append(element);
      } else {
        const element = document.createElement("a");
        element.href = href;
        element.rel = "noopener noreferrer";
        element.target = "_blank";
        element.textContent = label;
        parent.append(element);
      }
      index = match.index + match[0].length;
    }
    parent.append(document.createTextNode(text.slice(index)));
  }

  static code(language, code) {
    const pre = document.createElement("pre");
    const element = document.createElement("code");
    element.textContent = code;
    if (language) element.dataset.language = language;
    pre.append(element);
    return pre;
  }
}
