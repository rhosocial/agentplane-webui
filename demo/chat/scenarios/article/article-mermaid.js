// demo/chat/scenarios/article/article-mermaid.js
// A very small Mermaid subset: a chain of `A[Label] --> B{Decision}` edges,
// laid out top to bottom as an accessible SVG. There is no external library;
// a line outside the subset makes render() return null and the block falls
// back to the source with a labelled note.

export class MermaidFlow {
  static NS = "http://www.w3.org/2000/svg";

  static SHAPE = "\\[[^\\]]*\\]|\\{[^}]*\\}|\\([^)]*\\)";

  static EDGE = new RegExp(
    `^(?<from>[\\w-]+)(?<fromShape>${MermaidFlow.SHAPE})?\\s*-->\\s*` +
      `(?:\\|(?<label>[^|]*)\\|\\s*)?(?<to>[\\w-]+)(?<toShape>${MermaidFlow.SHAPE})?$`
  );

  static sequence = 0;

  static element(tag, text = null) {
    const element = document.createElementNS(MermaidFlow.NS, tag);
    if (text !== null) element.textContent = text;
    return element;
  }

  static parse(source) {
    const nodes = new Map();
    const edges = [];
    const lines = String(source ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (const line of lines) {
      const match = MermaidFlow.EDGE.exec(line);
      if (!match) return null;
      const { from, to, label, fromShape, toShape } = match.groups;
      MermaidFlow.add(nodes, from, fromShape);
      MermaidFlow.add(nodes, to, toShape);
      edges.push({ from, to, label: label ? label.trim() : "" });
    }
    return nodes.size ? { nodes: [...nodes.values()], edges } : null;
  }

  static add(nodes, id, shape) {
    const node = nodes.get(id) || { id, label: id, shape: "rect" };
    if (shape) {
      node.label = shape.slice(1, -1) || id;
      node.shape = shape[0] === "{" ? "decision" : shape[0] === "(" ? "pill" : "rect";
    }
    nodes.set(id, node);
  }

  // ---- layout --------------------------------------------------------------
  static render(source, { title = "", description = "" } = {}) {
    const graph = MermaidFlow.parse(source);
    if (!graph) return null;
    const width = 520;
    const height = 44;
    const gap = 42;
    const pad = 20;
    const total = pad * 2 + graph.nodes.length * height + (graph.nodes.length - 1) * gap;
    const svg = MermaidFlow.element("svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${total}`);
    svg.setAttribute("class", "mm-svg");
    svg.setAttribute("role", "img");
    const id = `mm-${(MermaidFlow.sequence += 1)}`;
    svg.setAttribute("aria-labelledby", `${id}-title${description ? ` ${id}-desc` : ""}`);
    const titleNode = MermaidFlow.element("title", title);
    titleNode.id = `${id}-title`;
    svg.append(titleNode);
    if (description) {
      const descNode = MermaidFlow.element("desc", description);
      descNode.id = `${id}-desc`;
      svg.append(descNode);
    }
    const marker = MermaidFlow.marker(id);
    svg.append(marker.defs);
    graph.nodes.forEach((node, index) => {
      node.index = index;
      node.y = pad + index * (height + gap);
      node.w = Math.min(400, Math.max(150, node.label.length * 7.6 + 36));
      node.x = width / 2 - node.w / 2;
      node.h = height;
    });
    graph.edges.forEach((edge) => svg.append(MermaidFlow.edge(graph, edge, marker.id)));
    graph.nodes.forEach((node) => svg.append(MermaidFlow.node(node)));
    return svg;
  }

  static marker(id) {
    const defs = MermaidFlow.element("defs");
    const marker = MermaidFlow.element("marker");
    marker.setAttribute("id", `${id}-arrow`);
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "8");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "7");
    marker.setAttribute("markerHeight", "7");
    marker.setAttribute("orient", "auto-start-reverse");
    const path = MermaidFlow.element("path");
    path.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
    path.setAttribute("class", "mm-arrow");
    marker.append(path);
    defs.append(marker);
    return { defs, id: `${id}-arrow` };
  }

  static edge(graph, edge, markerId) {
    const from = graph.nodes.find((node) => node.id === edge.from);
    const to = graph.nodes.find((node) => node.id === edge.to);
    const forward = to.index > from.index;
    const x1 = from.x + from.w / 2;
    const y1 = forward ? from.y + from.h : from.y;
    const x2 = to.x + to.w / 2;
    const y2 = forward ? to.y : to.y + to.h;
    const bend = Math.max(18, Math.abs(y2 - y1) / 2);
    const path = MermaidFlow.element("path");
    path.setAttribute(
      "d",
      `M ${x1} ${y1} C ${x1} ${y1 + (forward ? bend : -bend)}, ` +
        `${x2} ${y2 - (forward ? bend : -bend)}, ${x2} ${y2}`
    );
    path.setAttribute("class", "mm-edge");
    path.setAttribute("marker-end", `url(#${markerId})`);
    const group = MermaidFlow.element("g");
    group.append(path);
    if (edge.label) {
      const label = MermaidFlow.element("text", edge.label);
      label.setAttribute("x", String((x1 + x2) / 2 + 10));
      label.setAttribute("y", String((y1 + y2) / 2));
      label.setAttribute("class", "mm-edge-label");
      group.append(label);
    }
    return group;
  }

  static node(node) {
    const group = MermaidFlow.element("g");
    const title = MermaidFlow.element("title", node.label);
    group.append(title);
    if (node.shape === "decision") {
      const polygon = MermaidFlow.element("polygon");
      polygon.setAttribute(
        "points",
        `${node.x + node.w / 2} ${node.y} ${node.x + node.w} ${node.y + node.h / 2} ` +
          `${node.x + node.w / 2} ${node.y + node.h} ${node.x} ${node.y + node.h / 2}`
      );
      polygon.setAttribute("class", "mm-node mm-node--decision");
      group.append(polygon);
    } else {
      const shape = MermaidFlow.element("rect");
      shape.setAttribute("x", String(node.x));
      shape.setAttribute("y", String(node.y));
      shape.setAttribute("width", String(node.w));
      shape.setAttribute("height", String(node.h));
      shape.setAttribute("rx", node.shape === "pill" ? String(node.h / 2) : "10");
      shape.setAttribute("class", `mm-node mm-node--${node.shape}`);
      group.append(shape);
    }
    const label = MermaidFlow.element("text", node.label);
    label.setAttribute("x", String(node.x + node.w / 2));
    label.setAttribute("y", String(node.y + node.h / 2));
    label.setAttribute("class", "mm-label");
    group.append(label);
    return group;
  }
}
