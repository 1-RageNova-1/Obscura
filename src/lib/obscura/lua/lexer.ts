export type LuaTokenKind =
  | "identifier"
  | "keyword"
  | "number"
  | "string"
  | "symbol"
  | "eof";

export type LuaToken = {
  kind: LuaTokenKind;
  value: string;
  start: number;
  end: number;
  line: number;
  column: number;
};

export type LuaLexError = {
  message: string;
  offset: number;
  line: number;
  column: number;
};

export type LuaLexResult = {
  tokens: LuaToken[];
  errors: LuaLexError[];
};

const KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return",
  "then", "true", "until", "while",
]);

const OPERATORS = [
  "...", "..=", "//=", "<<=", ">>=", "==", "~=", "<=", ">=", "//", "<<",
  ">>", "..", "+=", "-=", "*=", "/=", "%=", "^=", "::", "+", "-", "*",
  "/", "%", "^", "#", "=", "<", ">", "(", ")", "{", "}", "[", "]", ";",
  ":", ",", ".",
];

const isAlpha = (char: string) => /[A-Za-z_]/.test(char);
const isDigit = (char: string) => char >= "0" && char <= "9";
const isAlphaNumeric = (char: string) => isAlpha(char) || isDigit(char);
const isWhitespace = (char: string) =>
  char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\v" || char === "\f";

function longBracketLevel(source: string, offset: number): number | null {
  if (source[offset] !== "[") return null;

  let cursor = offset + 1;
  while (source[cursor] === "=") cursor += 1;

  return source[cursor] === "[" ? cursor - offset - 1 : null;
}

function readLongBracket(
  source: string,
  offset: number,
  level: number,
): { end: number; closed: boolean } {
  const close = "]" + "=".repeat(level) + "]";
  const closeAt = source.indexOf(close, offset);

  return closeAt === -1
    ? { end: source.length, closed: false }
    : { end: closeAt + close.length, closed: true };
}

export function lexLua(source: string): LuaLexResult {
  const tokens: LuaToken[] = [];
  const errors: LuaLexError[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;

  const advance = (count = 1) => {
    const end = Math.min(offset + count, source.length);
    while (offset < end) {
      const char = source[offset];
      if (char === "\r") {
        if (source[offset + 1] === "\n" && offset + 1 < end) offset += 1;
        line += 1;
        column = 1;
      } else if (char === "\n") {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      offset += 1;
    }
  };

  const report = (message: string, at: number, atLine: number, atColumn: number) => {
    errors.push({ message, offset: at, line: atLine, column: atColumn });
  };

  const add = (
    kind: LuaTokenKind,
    start: number,
    startLine: number,
    startColumn: number,
  ) => {
    tokens.push({
      kind,
      value: source.slice(start, offset),
      start,
      end: offset,
      line: startLine,
      column: startColumn,
    });
  };

  while (offset < source.length) {
    const char = source[offset];

    if (isWhitespace(char)) {
      advance();
      continue;
    }

    const start = offset;
    const startLine = line;
    const startColumn = column;

    if (char === "-" && source[offset + 1] === "-") {
      advance(2);
      const level = longBracketLevel(source, offset);
      if (level !== null) {
        advance(level + 2);
        const result = readLongBracket(source, offset, level);
        advance(result.end - offset);
        if (!result.closed) {
          report("Unterminated long comment.", start, startLine, startColumn);
        }
      } else {
        while (offset < source.length && source[offset] !== "\n" && source[offset] !== "\r") {
          advance();
        }
      }
      continue;
    }

    if (char === "'" || char === '"') {
      const quote = char;
      advance();
      let closed = false;

      while (offset < source.length) {
        const current = source[offset];

        if (current === quote) {
          advance();
          closed = true;
          break;
        }

        if (current === "\n" || current === "\r") {
          report("Unescaped newline in quoted string.", start, startLine, startColumn);
          break;
        }

        if (current === "\\") {
          advance();
          if (offset >= source.length) break;
          if (source[offset] === "\r" && source[offset + 1] === "\n") {
            advance(2);
          } else {
            advance();
          }
          continue;
        }

        advance();
      }

      if (!closed && !errors.some((error) => error.offset === start)) {
        report("Unterminated quoted string.", start, startLine, startColumn);
      }

      add("string", start, startLine, startColumn);
      continue;
    }

    if (char === "[") {
      const level = longBracketLevel(source, offset);
      if (level !== null) {
        advance(level + 2);
        const result = readLongBracket(source, offset, level);
        advance(result.end - offset);
        if (!result.closed) {
          report("Unterminated long string.", start, startLine, startColumn);
        }
        add("string", start, startLine, startColumn);
        continue;
      }
    }

    if (isAlpha(char)) {
      advance();
      while (offset < source.length && isAlphaNumeric(source[offset])) advance();
      const value = source.slice(start, offset);
      add(KEYWORDS.has(value) ? "keyword" : "identifier", start, startLine, startColumn);
      continue;
    }

    if (isDigit(char) || (char === "." && isDigit(source[offset + 1] ?? ""))) {
      const rest = source.slice(offset);
      const numberMatch = rest.match(
        /^(?:0[xX](?:[0-9A-Fa-f]+(?:\.[0-9A-Fa-f]*)?|\.[0-9A-Fa-f]+)(?:[pP][+-]?\d+)?|(?:\d+\.(?!\.)\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)/,
      );

      if (numberMatch) {
        advance(numberMatch[0].length);
        add("number", start, startLine, startColumn);
        continue;
      }
    }

    const operator = OPERATORS.find((candidate) =>
      source.startsWith(candidate, offset),
    );

    if (operator) {
      advance(operator.length);
      add("symbol", start, startLine, startColumn);
      continue;
    }

    report("Unexpected character: " + JSON.stringify(char) + ".", start, startLine, startColumn);
    advance();
  }

  tokens.push({
    kind: "eof",
    value: "",
    start: source.length,
    end: source.length,
    line,
    column,
  });

  return { tokens, errors };
}
