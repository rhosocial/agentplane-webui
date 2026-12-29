// demo/chat/scenarios/article/article-latex.js
// A tiny TeX-to-MathML preview: fractions, roots, scripts, groups, Greek
// letters and common operators. It is a preview, not a TeX engine: an unknown
// command is reported so the block can say the expression is outside the
// demo subset. No external library and no HTML string path.

export class LatexMath {
  static NS = "http://www.w3.org/1998/Math/MathML";

  static GREEK = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ",
    eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ",
    nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ",
    chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
    Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  };

  static SYMBOLS = {
    times: "×", cdot: "·", pm: "±", mp: "∓", div: "÷", le: "≤", leq: "≤",
    ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡",
    to: "→", rightarrow: "→", leftarrow: "←", infty: "∞", sum: "∑",
    prod: "∏", int: "∫", partial: "∂", nabla: "∇", in: "∈", notin: "∉",
    subset: "⊂", cup: "∪", cap: "∩", forall: "∀", exists: "∃",
  };

  static SPACES = { quad: "1em", qquad: "2em", ",": "0.17em", ";": "0.28em", ":": "0.22em" };

  static TOKEN = /\\[a-zA-Z]+|\\.|[{}\^_]|\d+(?:\.\d+)?|[a-zA-Z]+|\s+|./gs;

  static element(tag, text = null) {
    const element = document.createElementNS(LatexMath.NS, tag);
    if (text !== null) element.textContent = text;
    return element;
  }

  static math(row) {
    const math = LatexMath.element("math");
    math.setAttribute("display", "inline");
    math.append(row);
    return math;
  }

  // ---- entry ---------------------------------------------------------------
  static render(source) {
    const state = {
      tokens: String(source ?? "").match(LatexMath.TOKEN) || [],
      index: 0,
      unsupported: false,
    };
    const row = LatexMath.parseRow(state, false);
    return { math: LatexMath.math(row), unsupported: state.unsupported };
  }

  // ---- recursive descent ---------------------------------------------------
  static parseRow(state, grouped) {
    const row = LatexMath.element("mrow");
    while (state.index < state.tokens.length) {
      const token = state.tokens[state.index];
      if (token === "}") {
        state.index += 1;
        if (grouped) break;
        continue;
      }
      if (token === "^" || token === "_") {
        state.index += 1;
        const base = row.lastElementChild || LatexMath.element("mi", "□");
        if (base.parentNode === row) base.remove();
        const script = LatexMath.parseArgument(state);
        const tag = token === "^" ? "msup" : "msub";
        const element = LatexMath.element(tag);
        element.append(base, script);
        row.append(element);
        continue;
      }
      const atom = LatexMath.parseAtom(state);
      if (atom) row.append(atom);
    }
    return row;
  }

  static parseArgument(state) {
    while (state.tokens[state.index] === " ") state.index += 1;
    if (state.tokens[state.index] === "{") {
      state.index += 1;
      return LatexMath.parseRow(state, true);
    }
    return LatexMath.parseAtom(state) || LatexMath.element("mrow");
  }

  static parseAtom(state) {
    const token = state.tokens[state.index];
    state.index += 1;
    if (token === undefined || token === " ") return null;
    if (token === "{") return LatexMath.parseRow(state, true);
    if (token === "}") return null;
    if (token.startsWith("\\")) {
      const name = token.slice(1);
      if (name === "frac") {
        const element = LatexMath.element("mfrac");
        element.append(LatexMath.parseArgument(state), LatexMath.parseArgument(state));
        return element;
      }
      if (name === "sqrt") {
        const element = LatexMath.element("msqrt");
        element.append(LatexMath.parseArgument(state));
        return element;
      }
      if (name === "text" || name === "mathrm") {
        const argument = LatexMath.parseArgument(state);
        const text = LatexMath.element("mtext", argument.textContent);
        return text;
      }
      if (LatexMath.GREEK[name]) return LatexMath.element("mi", LatexMath.GREEK[name]);
      if (LatexMath.SYMBOLS[name]) return LatexMath.element("mo", LatexMath.SYMBOLS[name]);
      if (LatexMath.SPACES[name]) {
        const space = LatexMath.element("mspace");
        space.setAttribute("width", LatexMath.SPACES[name]);
        return space;
      }
      state.unsupported = true;
      return LatexMath.element("mtext", token);
    }
    if (/^\d/.test(token)) return LatexMath.element("mn", token);
    if (/^[a-zA-Z]+$/.test(token)) return LatexMath.element("mi", token);
    if (/^[+\-=<>()[\],.|/!?:;]$/.test(token)) return LatexMath.element("mo", token);
    return LatexMath.element("mtext", token);
  }
}
