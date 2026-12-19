// src/rhosocial/webui/static/js/message.js
// A small ICU-style message formatter, no dependencies:
//
//   "Hello {name}"
//   "{count, plural, one {# item} other {# items}}"
//   "{gender, select, female {She} male {He} other {They}}"
//
// The plural rule comes from Intl.PluralRules for the active language, and
// the caller may pass formatters (number, date, currency) used by typed
// placeholders such as {amount, number}.

export class WebUiMessage {
  constructor(template) {
    this.template = String(template);
  }

  format(params = {}, formatters = {}) {
    return this.render(this.template, params, formatters);
  }

  render(template, params, formatters) {
    let output = "";
    let index = 0;
    while (index < template.length) {
      const open = template.indexOf("{", index);
      if (open < 0) {
        output += template.slice(index);
        break;
      }
      output += template.slice(index, open);
      const close = this.match(open, template);
      if (close < 0) {
        output += template.slice(open);
        break;
      }
      output += this.expression(template.slice(open + 1, close), params, formatters);
      index = close + 1;
    }
    return output;
  }

  match(open, template) {
    let depth = 0;
    for (let index = open; index < template.length; index += 1) {
      if (template[index] === "{") depth += 1;
      else if (template[index] === "}") {
        depth -= 1;
        if (depth === 0) return index;
      }
    }
    return -1;
  }

  splitArguments(body) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < body.length; index += 1) {
      const char = body[index];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === "," && depth === 0) {
        parts.push(body.slice(start, index).trim());
        start = index + 1;
      }
    }
    parts.push(body.slice(start).trim());
    return parts;
  }

  choices(body) {
    const choices = new Map();
    let index = 0;
    while (index < body.length) {
      while (index < body.length && !/[a-z0-9_-]/i.test(body[index])) index += 1;
      const keyStart = index;
      while (index < body.length && /[a-z0-9_-]/i.test(body[index])) index += 1;
      const key = body.slice(keyStart, index);
      while (index < body.length && body[index] !== "{") index += 1;
      if (index >= body.length) break;
      const close = this.match(index, body);
      if (close < 0) break;
      choices.set(key, body.slice(index + 1, close));
      index = close + 1;
    }
    return choices;
  }

  expression(body, params, formatters) {
    const [name, type, rest] = this.splitArguments(body);
    const value = params[name];
    if (type === undefined) {
      return value === undefined ? `{${name}}` : String(value);
    }
    if (type === "plural") {
      const choices = this.choices(rest || "");
      const count = Number(value) || 0;
      const rule = formatters.plural ? formatters.plural(count) : count === 1 ? "one" : "other";
      const template = choices.get(rule) ?? choices.get("other") ?? "";
      const formatted = formatters.number ? formatters.number(count) : String(count);
      return this.render(template.replace(/#/g, formatted), params, formatters);
    }
    if (type === "select") {
      const choices = this.choices(rest || "");
      const template = choices.get(String(value)) ?? choices.get("other") ?? "";
      return this.render(template, params, formatters);
    }
    if (formatters[type]) return formatters[type](value);
    return value === undefined ? `{${name}}` : String(value);
  }
}
