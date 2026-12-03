import type { LuaToken } from "./lexer";

export type LuaExpression =
  | { type: "nil" | "boolean" | "number" | "string"; value: string }
  | { type: "identifier"; name: string }
  | { type: "vararg" }
  | { type: "unary"; operator: string; argument: LuaExpression }
  | { type: "binary"; operator: string; left: LuaExpression; right: LuaExpression }
  | { type: "index"; object: LuaExpression; key: LuaExpression }
  | { type: "member"; object: LuaExpression; name: string }
  | { type: "call"; callee: LuaExpression; arguments: LuaExpression[] }
  | { type: "methodCall"; object: LuaExpression; method: string; arguments: LuaExpression[] }
  | { type: "table"; fields: Array<{ key?: LuaExpression; value: LuaExpression }> }
  | { type: "function"; parameters: string[]; vararg: boolean; body: LuaStatement[] };

export type LuaStatement =
  | { type: "empty" | "break" }
  | { type: "return"; values: LuaExpression[] }
  | { type: "expression"; expression: LuaExpression }
  | { type: "assignment"; targets: LuaExpression[]; values: LuaExpression[] }
  | { type: "local"; names: string[]; values: LuaExpression[] }
  | { type: "localFunction"; name: string; value: Extract<LuaExpression, { type: "function" }> }
  | { type: "functionDeclaration"; target: LuaExpression; value: Extract<LuaExpression, { type: "function" }> }
  | { type: "if"; branches: Array<{ condition: LuaExpression; body: LuaStatement[] }>; otherwise: LuaStatement[] }
  | { type: "while"; condition: LuaExpression; body: LuaStatement[] }
  | { type: "repeat"; body: LuaStatement[]; condition: LuaExpression }
  | { type: "do"; body: LuaStatement[] }
  | { type: "numericFor"; name: string; initial: LuaExpression; limit: LuaExpression; step?: LuaExpression; body: LuaStatement[] }
  | { type: "genericFor"; names: string[]; values: LuaExpression[]; body: LuaStatement[] }
  | { type: "label"; name: string }
  | { type: "goto"; name: string };

export type LuaParseError = { message: string; token: LuaToken };
export type LuaParseResult = { body: LuaStatement[]; errors: LuaParseError[] };

const BINARY_PRECEDENCE: Record<string, [number, number]> = {
  or: [1, 1], and: [2, 2],
  "<": [3, 3], ">": [3, 3], "<=": [3, 3], ">=": [3, 3], "~=": [3, 3], "==": [3, 3],
  "|": [4, 4], "~": [5, 5], "&": [6, 6], "<<": [7, 7], ">>": [7, 7],
  "..": [9, 8], "+": [10, 10], "-": [10, 10],
  "*": [11, 11], "/": [11, 11], "//": [11, 11], "%": [11, 11],
  "^": [14, 13],
};
const UNARY = new Set(["not", "#", "-", "~"]);
const BLOCK_END = new Set(["end", "else", "elseif", "until", "<eof>"]);

export class LuaParser {
  private index = 0;
  readonly errors: LuaParseError[] = [];

  constructor(private readonly tokens: LuaToken[]) {}

  private current(): LuaToken { return this.tokens[this.index] ?? this.tokens[this.tokens.length - 1]; }
  private previous(): LuaToken { return this.tokens[Math.max(0, this.index - 1)]; }
  private at(value: string): boolean { return this.current().value === value; }
  private advance(): LuaToken {
    const token = this.current();
    if (token.kind !== "eof") this.index += 1;
    return token;
  }
  private match(value: string): boolean {
    if (!this.at(value)) return false;
    this.advance();
    return true;
  }
  private expect(value: string): LuaToken {
    if (this.at(value)) return this.advance();
    this.fail(`Expected "${value}", found "${this.current().value || "end of file"}".`);
    return this.current();
  }
  private fail(message: string): void { this.errors.push({ message, token: this.current() }); }
  private identifier(): string {
    if (this.current().kind === "identifier") return this.advance().value;
    this.fail("Expected an identifier.");
    return "__parse_error";
  }

  parse(): LuaParseResult {
    const body = this.block();
    if (!this.at("<eof>") && this.current().kind !== "eof") this.fail("Unexpected token after the block.");
    return { body, errors: this.errors };
  }

  private block(): LuaStatement[] {
    const body: LuaStatement[] = [];
    while (this.current().kind !== "eof" && !BLOCK_END.has(this.current().value)) {
      const before = this.index;
      const statement = this.statement();
      if (statement) body.push(statement);
      if (this.index === before) {
        this.fail("Parser could not advance past this token.");
        this.advance();
      }
      if (statement?.type === "return" || statement?.type === "break") {
        if (!BLOCK_END.has(this.current().value) && !this.at(";") && this.current().kind !== "eof") {
          this.fail("Return or break must be the final statement in its block.");
        }
        this.match(";");
        break;
      }
    }
    return body;
  }

  private statement(): LuaStatement | null {
    if (this.match(";")) return { type: "empty" };
    if (this.match("break")) return { type: "break" };
    if (this.match("goto")) return { type: "goto", name: this.identifier() };
    if (this.match("::")) {
      const name = this.identifier();
      this.expect("::");
      return { type: "label", name };
    }
    if (this.match("do")) {
      const body = this.block(); this.expect("end");
      return { type: "do", body };
    }
    if (this.match("while")) {
      const condition = this.expression(); this.expect("do");
      const body = this.block(); this.expect("end");
      return { type: "while", condition, body };
    }
    if (this.match("repeat")) {
      const body = this.block(); this.expect("until");
      return { type: "repeat", body, condition: this.expression() };
    }
    if (this.match("if")) {
      const branches = [{ condition: this.expression(), body: [] as LuaStatement[] }];
      this.expect("then"); branches[0].body = this.block();
      while (this.match("elseif")) {
        const condition = this.expression(); this.expect("then");
        branches.push({ condition, body: this.block() });
      }
      const otherwise = this.match("else") ? this.block() : [];
      this.expect("end");
      return { type: "if", branches, otherwise };
    }
    if (this.match("for")) {
      const name = this.identifier();
      if (this.match("=")) {
        const initial = this.expression(); this.expect(",");
        const limit = this.expression();
        const step = this.match(",") ? this.expression() : undefined;
        this.expect("do"); const body = this.block(); this.expect("end");
        return { type: "numericFor", name, initial, limit, step, body };
      }
      const names = [name];
      while (this.match(",")) names.push(this.identifier());
      this.expect("in");
      const values = this.expressionList();
      this.expect("do"); const body = this.block(); this.expect("end");
      return { type: "genericFor", names, values, body };
    }
    if (this.match("local")) {
      if (this.match("function")) {
        const name = this.identifier();
        return { type: "localFunction", name, value: this.functionBody() };
      }
      const names = [this.identifier()];
      while (this.match(",")) names.push(this.identifier());
      const values = this.match("=") ? this.expressionList() : [];
      return { type: "local", names, values };
    }
    if (this.match("function")) {
      let target: LuaExpression = { type: "identifier", name: this.identifier() };
      while (this.match(".")) target = { type: "member", object: target, name: this.identifier() };
      if (this.match(":")) {
        target = { type: "member", object: target, name: this.identifier() };
      }
      return { type: "functionDeclaration", target, value: this.functionBody() };
    }
    if (this.match("return")) {
      const values = this.current().kind === "eof" || BLOCK_END.has(this.current().value) || this.at(";") ? [] : this.expressionList();
      return { type: "return", values };
    }

    const first = this.suffixedExpression();
    if (this.at("=") || this.at(",")) {
      const targets = [first];
      while (this.match(",")) targets.push(this.suffixedExpression());
      this.expect("=");
      return { type: "assignment", targets, values: this.expressionList() };
    }
    if (first.type === "call" || first.type === "methodCall") return { type: "expression", expression: first };
    this.fail("Expected an assignment or function call.");
    return { type: "expression", expression: first };
  }

  private functionBody(): Extract<LuaExpression, { type: "function" }> {
    this.expect("(");
    const parameters: string[] = [];
    let vararg = false;
    if (!this.at(")")) {
      if (this.match("...")) vararg = true;
      else {
        parameters.push(this.identifier());
        while (this.match(",")) {
          if (this.match("...")) { vararg = true; break; }
          parameters.push(this.identifier());
        }
      }
    }
    this.expect(")");
    const body = this.block(); this.expect("end");
    return { type: "function", parameters, vararg, body };
  }

  private expressionList(): LuaExpression[] {
    const values = [this.expression()];
    while (this.match(",")) values.push(this.expression());
    return values;
  }

  private expression(minimum = 0): LuaExpression {
    let left: LuaExpression;
    if (UNARY.has(this.current().value)) {
      const operator = this.advance().value;
      left = { type: "unary", operator, argument: this.expression(12) };
    } else {
      left = this.simpleExpression();
    }

    while (true) {
      const precedence = BINARY_PRECEDENCE[this.current().value];
      if (!precedence || precedence[0] <= minimum) break;
      const operator = this.advance().value;
      const right = this.expression(precedence[1]);
      left = { type: "binary", operator, left, right };
    }
    return left;
  }

  private simpleExpression(): LuaExpression {
    const token = this.current();
    if (this.match("nil")) return { type: "nil", value: "nil" };
    if (this.match("true") || this.match("false")) return { type: "boolean", value: token.value };
    if (token.kind === "number") { this.advance(); return { type: "number", value: token.value }; }
    if (token.kind === "string") { this.advance(); return { type: "string", value: token.value }; }
    if (this.match("...")) return { type: "vararg" };
    if (this.match("function")) return this.functionBody();
    if (this.at("{")) return this.tableConstructor();
    if (this.match("(")) {
      const value = this.expression(); this.expect(")");
      return this.suffixes(value);
    }
    if (token.kind === "identifier") return this.suffixedExpression();
    this.fail(`Expected an expression, found "${token.value}".`);
    if (token.kind !== "eof") this.advance();
    return { type: "nil", value: "nil" };
  }

  private suffixedExpression(): LuaExpression {
    return this.suffixes({ type: "identifier", name: this.identifier() });
  }

  private suffixes(base: LuaExpression): LuaExpression {
    let value = base;
    while (true) {
      if (this.match("[")) {
        const key = this.expression(); this.expect("]");
        value = { type: "index", object: value, key };
      } else if (this.match(".")) {
        value = { type: "member", object: value, name: this.identifier() };
      } else if (this.match(":")) {
        const method = this.identifier();
        value = { type: "methodCall", object: value, method, arguments: this.arguments() };
      } else if (this.at("(") || this.at("{") || this.current().kind === "string") {
        value = { type: "call", callee: value, arguments: this.arguments() };
      } else break;
    }
    return value;
  }

  private arguments(): LuaExpression[] {
    if (this.match("(")) {
      if (this.match(")")) return [];
      const args = this.expressionList(); this.expect(")");
      return args;
    }
    if (this.at("{")) return [this.tableConstructor()];
    if (this.current().kind === "string") {
      const token = this.advance();
      return [{ type: "string", value: token.value }];
    }
    this.fail("Expected function-call arguments.");
    return [];
  }

  private tableConstructor(): Extract<LuaExpression, { type: "table" }> {
    this.expect("{");
    const fields: Array<{ key?: LuaExpression; value: LuaExpression }> = [];
    while (!this.at("}") && this.current().kind !== "eof") {
      if (this.match("[")) {
        const key = this.expression(); this.expect("]"); this.expect("=");
        fields.push({ key, value: this.expression() });
      } else if (this.current().kind === "identifier" && this.tokens[this.index + 1]?.value === "=") {
        const key = { type: "string" as const, value: this.advance().value };
        this.expect("=");
        fields.push({ key, value: this.expression() });
      } else {
        fields.push({ value: this.expression() });
      }
      if (!this.match(",") && !this.match(";")) break;
    }
    this.expect("}");
    return { type: "table", fields };
  }
}

export function parseLua(tokens: LuaToken[]): LuaParseResult {
  return new LuaParser(tokens).parse();
}
