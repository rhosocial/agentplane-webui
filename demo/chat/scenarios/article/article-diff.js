// demo/chat/scenarios/article/article-diff.js
// Word-level diff between two short texts, used by the suggestion card. A
// token keeps its trailing whitespace so unchanged runs read exactly like the
// source. Pure value object: no DOM here.

export class WordDiff {
  //: CJK runs have no spaces, so each character is its own token there.
  static TOKEN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]\s*|\S+\s*/g;

  static tokens(text) {
    return String(text ?? "").match(WordDiff.TOKEN) || [];
  }

  static compare(before, after) {
    const left = WordDiff.tokens(before);
    const right = WordDiff.tokens(after);
    const rows = left.length;
    const columns = right.length;
    const table = Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1));
    for (let row = rows - 1; row >= 0; row -= 1) {
      for (let column = columns - 1; column >= 0; column -= 1) {
        table[row][column] =
          left[row] === right[column]
            ? table[row + 1][column + 1] + 1
            : Math.max(table[row + 1][column], table[row][column + 1]);
      }
    }
    const operations = [];
    let row = 0;
    let column = 0;
    while (row < rows && column < columns) {
      if (left[row] === right[column]) {
        operations.push({ kind: "same", text: left[row] });
        row += 1;
        column += 1;
      } else if (table[row + 1][column] >= table[row][column + 1]) {
        operations.push({ kind: "remove", text: left[row] });
        row += 1;
      } else {
        operations.push({ kind: "add", text: right[column] });
        column += 1;
      }
    }
    while (row < rows) {
      operations.push({ kind: "remove", text: left[row] });
      row += 1;
    }
    while (column < columns) {
      operations.push({ kind: "add", text: right[column] });
      column += 1;
    }
    return WordDiff.merge(operations);
  }

  static merge(operations) {
    const merged = [];
    operations.forEach((operation) => {
      const last = merged[merged.length - 1];
      if (last && last.kind === operation.kind) last.text += operation.text;
      else merged.push({ kind: operation.kind, text: operation.text });
    });
    return merged;
  }

  static changes(operations) {
    return operations.filter((operation) => operation.kind !== "same");
  }

  static summary(operations) {
    const changes = WordDiff.changes(operations);
    return {
      added: changes.filter((operation) => operation.kind === "add").length,
      removed: changes.filter((operation) => operation.kind === "remove").length,
    };
  }
}
