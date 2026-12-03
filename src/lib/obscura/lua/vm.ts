import { lexLua } from "./lexer";
import type { LuaExpression, LuaStatement } from "./parser";
import { parseLua } from "./parser";

type Instruction = [number, ...(number | number[])[]];
type LValue =
  | { kind: "local"; register: number }
  | { kind: "global"; constant: number }
  | { kind: "table"; object: number; key: number };

const BINARY_OPERATORS = ["+", "-", "*", "/", "%", "^", "..", "==", "~=", "<", ">", "<=", ">="] as const;
const UNARY_OPERATORS = ["not", "-", "#"] as const;
const OPCODE_NAMES = [
  "LOADK", "LOADB", "LOADNIL", "MOVE", "GETGLOBAL", "SETGLOBAL",
  "GETTABLE", "SETTABLE", "NEWTABLE", "UNARY", "BINARY", "CALL",
  "JUMP", "JUMPIF", "JUMPIFNOT", "RETURN", "HALT",
] as const;
function decodeLuaString(raw: string): string {
  if (!raw.startsWith("[") && raw[0] !== "'" && raw[0] !== '"' ) return raw;
  if (raw.startsWith("[")) {
    const match = raw.match(/^\[(=*)\[([\s\S]*)\]\1\]$/);
    if (!match) throw new Error("Invalid long string literal.");
    return match[2].replace(/^\r?\n/, "");
  }
  const quote = raw[0];
  if ((quote !== "'" && quote !== '"') || raw[raw.length - 1] !== quote) {
    throw new Error("Invalid quoted string literal.");
  }
  const input = raw.slice(1, -1);
  let output = "";
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char !== "\\") {
      output += char;
      continue;
    }
    const next = input[++i];
    if (next === undefined) throw new Error("Incomplete escape sequence.");
    const simple: Record<string, string> = {
      a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\x0b",
      "\\": "\\", '"': '"', "'": "'",
    };
    if (Object.prototype.hasOwnProperty.call(simple, next)) output += simple[next];
    else if (next === "\n") output += "\n";
    else if (next === "\r") {
      if (input[i + 1] === "\n") i++;
      output += "\n";
    } else if (next === "z") {
      while (i + 1 < input.length && /\s/.test(input[i + 1])) i++;
    } else if (next === "x") {
      const hex = input.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error("Invalid hexadecimal escape.");
      output += String.fromCharCode(parseInt(hex, 16));
      i += 2;
    } else if (/[0-9]/.test(next)) {
      let digits = next;
      while (digits.length < 3 && /[0-9]/.test(input[i + 1] ?? "")) digits += input[++i];
      const value = Number(digits);
      if (value > 255) throw new Error("Decimal escape exceeds 255.");
      output += String.fromCharCode(value);
    } else throw new Error("Unsupported Lua escape sequence: \\" + next);
  }
  return output;
}

class LuaVmCompiler {
  private readonly code: Instruction[] = [];
  private readonly strings: string[] = [];
  private readonly scopes: Array<Map<string, number>> = [new Map()];
  private readonly loops: Array<number[]> = [];
  private nextRegister = 0;

  constructor(private readonly body: LuaStatement[]) {}

  compile(): { code: Instruction[]; strings: string[]; registerCount: number } {
    this.compileBlock(this.body, false);
    this.emit("HALT");
    return { code: this.code, strings: this.strings, registerCount: this.nextRegister };
  }

  private emit(name: string, ...args: Array<number | number[]>): number {
    const instruction = [this.opcodeIndex(name), ...args] as Instruction;
    this.code.push(instruction);
    return this.code.length - 1;
  }

  private opcodeIndex(name: string): number {
    return OPCODE_NAMES.indexOf(name as typeof OPCODE_NAMES[number]) + 1;
  }

  private patch(instruction: number, operand: number, target: number): void {
    this.code[instruction][operand] = target + 1;
  }

  private register(): number {
    return ++this.nextRegister;
  }

  private constant(value: string): number {
    const existing = this.strings.indexOf(value);
    if (existing !== -1) return existing + 1;
    this.strings.push(value);
    return this.strings.length;
  }

  private pushScope(): void { this.scopes.push(new Map()); }
  private popScope(): void { this.scopes.pop(); }

  private declare(name: string): number {
    const scope = this.scopes[this.scopes.length - 1];
    if (scope.has(name)) throw new Error("Duplicate local declaration: " + name);
    const register = this.register();
    scope.set(name, register);
    return register;
  }

  private resolve(name: string): number | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const register = this.scopes[i].get(name);
      if (register !== undefined) return register;
    }
    return undefined;
  }

  private loadString(value: string): number {
    const register = this.register();
    this.emit("LOADK", register, 0, this.constant(value));
    return register;
  }

  private loadNumber(value: number): number {
    const register = this.register();
    this.emit("LOADK", register, 1, this.constant(String(value)));
    return register;
  }

  private compileExpression(node: LuaExpression): number {
    if (node.type === "string") return this.loadString(decodeLuaString(node.value));
    if (node.type === "number") {
      const register = this.register();
      this.emit("LOADK", register, 1, this.constant(node.value));
      return register;
    }
    if (node.type === "boolean") {
      const register = this.register();
      this.emit("LOADB", register, node.value === "true" ? 1 : 0);
      return register;
    }
    if (node.type === "nil") {
      const register = this.register();
      this.emit("LOADNIL", register);
      return register;
    }
    if (node.type === "identifier") {
      const local = this.resolve(node.name);
      if (local !== undefined) {
        const register = this.register();
        this.emit("MOVE", register, local);
        return register;
      }
      const register = this.register();
      this.emit("GETGLOBAL", register, this.constant(node.name));
      return register;
    }
    if (node.type === "vararg") throw new Error("Vararg expressions are not supported by this VM build yet.");
    if (node.type === "function") throw new Error("Function literals are not supported by this VM build yet.");
    if (node.type === "unary") {
      if (!(UNARY_OPERATORS as readonly string[]).includes(node.operator)) {
        throw new Error("Unsupported unary operator: " + node.operator);
      }
      const argument = this.compileExpression(node.argument);
      const result = this.register();
      this.emit("UNARY", result, UNARY_OPERATORS.indexOf(node.operator as typeof UNARY_OPERATORS[number]) + 1, argument);
      return result;
    }
    if (node.type === "binary") {
      if (node.operator === "and" || node.operator === "or") {
        const left = this.compileExpression(node.left);
        const result = this.register();
        this.emit("MOVE", result, left);
        const jump = this.emit(node.operator === "and" ? "JUMPIFNOT" : "JUMPIF", left, 0);
        const right = this.compileExpression(node.right);
        this.emit("MOVE", result, right);
        this.patch(jump, 2, this.code.length);
        return result;
      }
      if (!(BINARY_OPERATORS as readonly string[]).includes(node.operator)) {
        throw new Error("Unsupported binary operator: " + node.operator);
      }
      const left = this.compileExpression(node.left);
      const right = this.compileExpression(node.right);
      const result = this.register();
      this.emit("BINARY", result, BINARY_OPERATORS.indexOf(node.operator as typeof BINARY_OPERATORS[number]) + 1, left, right);
      return result;
    }
    if (node.type === "member") {
      const object = this.compileExpression(node.object);
      const key = this.loadString(node.name);
      const result = this.register();
      this.emit("GETTABLE", result, object, key);
      return result;
    }
    if (node.type === "index") {
      const object = this.compileExpression(node.object);
      const key = this.compileExpression(node.key);
      const result = this.register();
      this.emit("GETTABLE", result, object, key);
      return result;
    }
    if (node.type === "call") {
      const callee = this.compileExpression(node.callee);
      const args = node.arguments.map((argument) => this.compileExpression(argument));
      const result = this.register();
      this.emit("CALL", callee, result, args);
      return result;
    }
    if (node.type === "methodCall") {
      const object = this.compileExpression(node.object);
      const key = this.loadString(node.method);
      const callee = this.register();
      this.emit("GETTABLE", callee, object, key);
      const args = [object, ...node.arguments.map((argument) => this.compileExpression(argument))];
      const result = this.register();
      this.emit("CALL", callee, result, args);
      return result;
    }
    if (node.type === "table") {
      const table = this.register();
      this.emit("NEWTABLE", table);
      let arrayIndex = 1;
      for (const field of node.fields) {
        const key = field.key ? this.compileExpression(field.key) : this.loadNumber(arrayIndex++);
        const value = this.compileExpression(field.value);
        this.emit("SETTABLE", table, key, value);
      }
      return table;
    }
    throw new Error("Unsupported expression node.");
  }

  private compileTarget(node: LuaExpression): LValue {
    if (node.type === "identifier") {
      const local = this.resolve(node.name);
      return local === undefined
        ? { kind: "global", constant: this.constant(node.name) }
        : { kind: "local", register: local };
    }
    if (node.type === "member") {
      const object = this.compileExpression(node.object);
      const key = this.loadString(node.name);
      return { kind: "table", object, key };
    }
    if (node.type === "index") {
      const object = this.compileExpression(node.object);
      const key = this.compileExpression(node.key);
      return { kind: "table", object, key };
    }
    throw new Error("Invalid assignment target.");
  }

  private assign(target: LValue, value: number): void {
    if (target.kind === "local") this.emit("MOVE", target.register, value);
    else if (target.kind === "global") this.emit("SETGLOBAL", target.constant, value);
    else this.emit("SETTABLE", target.object, target.key, value);
  }

  private compileBlock(statements: LuaStatement[], createScope = true): void {
    if (createScope) this.pushScope();
    for (const statement of statements) this.compileStatement(statement);
    if (createScope) this.popScope();
  }

  private compileStatement(statement: LuaStatement): void {
    if (statement.type === "empty") return;
    if (statement.type === "expression") {
      this.compileExpression(statement.expression);
      return;
    }
    if (statement.type === "local") {
      const values = statement.values.map((value) => this.compileExpression(value));
      const targets = statement.names.map((name) => this.declare(name));
      targets.forEach((target, index) => {
        if (values[index] !== undefined) this.emit("MOVE", target, values[index]);
        else this.emit("LOADNIL", target);
      });
      return;
    }
    if (statement.type === "assignment") {
      const targets = statement.targets.map((target) => this.compileTarget(target));
      const values = statement.values.map((value) => this.compileExpression(value));
      targets.forEach((target, index) => {
        let value = values[index];
        if (value === undefined) {
          value = this.register();
          this.emit("LOADNIL", value);
        }
        this.assign(target, value);
      });
      return;
    }
    if (statement.type === "return") {
      if (statement.values.length > 1) throw new Error("Multiple return values are not supported by this VM build yet.");
      if (statement.values.length === 0) this.emit("RETURN", 0);
      else this.emit("RETURN", this.compileExpression(statement.values[0]));
      return;
    }
    if (statement.type === "if") {
      const exits: number[] = [];
      for (const branch of statement.branches) {
        const condition = this.compileExpression(branch.condition);
        const skip = this.emit("JUMPIFNOT", condition, 0);
        this.compileBlock(branch.body);
        exits.push(this.emit("JUMP", 0));
        this.patch(skip, 2, this.code.length);
      }
      this.compileBlock(statement.otherwise);
      for (const exit of exits) this.patch(exit, 1, this.code.length);
      return;
    }
    if (statement.type === "while") {
      const start = this.code.length;
      const condition = this.compileExpression(statement.condition);
      const exit = this.emit("JUMPIFNOT", condition, 0);
      const breaks: number[] = [];
      this.loops.push(breaks);
      this.compileBlock(statement.body);
      this.loops.pop();
      this.emit("JUMP", start + 1);
      const end = this.code.length;
      this.patch(exit, 2, end);
      breaks.forEach((jump) => this.patch(jump, 1, end));
      return;
    }
    if (statement.type === "repeat") {
      const start = this.code.length;
      this.pushScope();
      const breaks: number[] = [];
      this.loops.push(breaks);
      this.compileBlock(statement.body, false);
      this.loops.pop();
      const condition = this.compileExpression(statement.condition);
      const repeat = this.emit("JUMPIFNOT", condition, 0);
      this.patch(repeat, 2, start);
      this.popScope();
      const end = this.code.length;
      breaks.forEach((jump) => this.patch(jump, 1, end));
      return;
    }
    if (statement.type === "do") {
      this.compileBlock(statement.body);
      return;
    }
    if (statement.type === "break") {
      const loop = this.loops[this.loops.length - 1];
      if (!loop) throw new Error("The break statement is outside a loop.");
      loop.push(this.emit("JUMP", 0));
      return;
    }
    if (statement.type === "localFunction" || statement.type === "functionDeclaration") {
      throw new Error("Function declarations are not supported by this VM build yet.");
    }
    if (statement.type === "numericFor" || statement.type === "genericFor") {
      throw new Error("For loops are not supported by this VM build yet.");
    }
    if (statement.type === "label" || statement.type === "goto") {
      throw new Error("Labels and goto are not supported by this VM build yet.");
    }
    throw new Error("Unsupported statement node.");
  }
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function buildRuntime(code: Instruction[], strings: string[]): string {
  const key = randomInt(19, 211);
  const nonce = randomInt(3, 37);
  const opcodeValues = OPCODE_NAMES.map(() => randomInt(31, 997));
  while (new Set(opcodeValues).size !== opcodeValues.length) {
    for (let i = 0; i < opcodeValues.length; i++) opcodeValues[i] = randomInt(31, 997);
  }
  const opcodes = new Map(OPCODE_NAMES.map((name, index) => [name, opcodeValues[index]]));
  const encoded = strings.map((value) =>
    Array.from(new TextEncoder().encode(value), (byte, index) => (byte + key + (index + 1) * nonce) % 256),
  );
  const serializedCode = code.map((instruction) => {
    const name = OPCODE_NAMES[instruction[0] - 1];
    const args = instruction.slice(1).map((value) =>
      Array.isArray(value) ? "{" + value.join(",") + "}" : String(value),
    );
    return "{" + [opcodes.get(name)!, ...args].join(",") + "}";
  }).join(",");
  const serializedStrings = encoded.map((bytes) => "{" + bytes.join(",") + "}").join(",");
  const binary = BINARY_OPERATORS.map((operator, index) =>
    "if q==" + (index + 1) + " then R[a]=R[b]" + operator + "R[c]",
  ).join(" elseif ");
  const unary = UNARY_OPERATORS.map((operator, index) => {
    const expression = operator === "not" ? "not R[b]" : operator === "-" ? "-R[b]" : "#R[b]";
    return "if q==" + (index + 1) + " then R[a]=" + expression;
  }).join(" elseif ");

  const dispatch = OPCODE_NAMES.map((name, index) => {
    const id = opcodeValues[index];
    switch (name) {
      case "LOADK": return "if O==" + id + " then if X[3]==0 then R[X[2]]=S[X[4]] else R[X[2]]=tonumber(S[X[4]]) end";
      case "LOADB": return "if O==" + id + " then R[X[2]]=X[3]~=0";
      case "LOADNIL": return "if O==" + id + " then R[X[2]]=nil";
      case "MOVE": return "if O==" + id + " then R[X[2]]=R[X[3]]";
      case "GETGLOBAL": return "if O==" + id + " then R[X[2]]=E[S[X[3]]]";
      case "SETGLOBAL": return "if O==" + id + " then E[S[X[2]]]=R[X[3]]";
      case "GETTABLE": return "if O==" + id + " then R[X[2]]=R[X[3]][R[X[4]]]";
      case "SETTABLE": return "if O==" + id + " then R[X[2]][R[X[3]]]=R[X[4]]";
      case "NEWTABLE": return "if O==" + id + " then R[X[2]]={}";
      case "UNARY": return "if O==" + id + " then local a,b,q=X[2],X[4],X[3];" + unary + " end";
      case "BINARY": return "if O==" + id + " then local a,b,c,q=X[2],X[4],X[5],X[3];" + binary + " end";
      case "CALL": return "if O==" + id + " then local p={};for j=1,#X[4] do p[j]=R[X[4][j]] end;R[X[3]]=R[X[2]](U(p,1,#X[4]))";
      case "JUMP": return "if O==" + id + " then P=X[2]";
      case "JUMPIF": return "if O==" + id + " then if R[X[2]] then P=X[3] end";
      case "JUMPIFNOT": return "if O==" + id + " then if not R[X[2]] then P=X[3] end";
      case "RETURN": return "if O==" + id + " then if X[2]==0 then return end;return R[X[2]]";
      case "HALT": return "if O==" + id + " then return";
    }
  }).join(" elseif ");

  return "return(function(...)local K=" + key + ";local N=" + nonce +
    ";local C={" + serializedStrings +
    "};local S={};for i=1,#C do local t=C[i];local z={};for j=1,#t do z[j]=string.char((t[j]-K-j*N)%256)end;S[i]=table.concat(z)end;" +
    "local E=(getfenv and getfenv())or _ENV or _G;local U=table.unpack or unpack;local I={" +
    serializedCode + "};local R={};local P=1;while true do local X=I[P];if not X then break end;P=P+1;local O=X[1];" +
    dispatch + " end end)(...)";
}

export type ObscuraVmResult = {
  output: string;
  tokenCount: number;
  instructionCount: number;
  constantCount: number;
  virtualized: true;
};

export function obfuscateLuaVm(source: string): ObscuraVmResult {
  const lexical = lexLua(source);
  if (lexical.errors.length) {
    const first = lexical.errors[0];
    throw new Error("Lexer error at " + first.line + ":" + first.column + ": " + first.message);
  }
  const parsed = parseLua(lexical.tokens);
  if (parsed.errors.length) {
    const first = parsed.errors[0];
    throw new Error("Parser error at " + first.token.line + ":" + first.token.column + ": " + first.message);
  }
  const compiled = new LuaVmCompiler(parsed.body).compile();
  return {
    output: buildRuntime(compiled.code, compiled.strings),
    tokenCount: lexical.tokens.length - 1,
    instructionCount: compiled.code.length,
    constantCount: compiled.strings.length,
    virtualized: true,
  };
}
