import { lexLua } from "./lexer";
import type { LuaExpression, LuaStatement } from "./parser";
import { parseLua } from "./parser";

type Scope = Map<string, string>;

const RESERVED = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return",
  "then", "true", "until", "while",
]);

function collectNames(body: LuaStatement[], names: Set<string>) {
  const expression = (node: LuaExpression): void => {
    if (node.type === "identifier") names.add(node.name);
    else if (node.type === "unary") expression(node.argument);
    else if (node.type === "binary") { expression(node.left); expression(node.right); }
    else if (node.type === "index") { expression(node.object); expression(node.key); }
    else if (node.type === "member") expression(node.object);
    else if (node.type === "call") { expression(node.callee); node.arguments.forEach(expression); }
    else if (node.type === "methodCall") { expression(node.object); node.arguments.forEach(expression); }
    else if (node.type === "table") node.fields.forEach((field) => { if (field.key) expression(field.key); expression(field.value); });
    else if (node.type === "function") { node.parameters.forEach((name) => names.add(name)); collectNames(node.body, names); }
  };
  for (const statement of body) {
    if (statement.type === "local") statement.names.forEach((name) => names.add(name));
    else if (statement.type === "localFunction") names.add(statement.name);
    else if (statement.type === "numericFor") { names.add(statement.name); collectNames(statement.body, names); expression(statement.initial); expression(statement.limit); if (statement.step) expression(statement.step); }
    else if (statement.type === "genericFor") { statement.names.forEach((name) => names.add(name)); statement.values.forEach(expression); collectNames(statement.body, names); }
    else if (statement.type === "assignment") { statement.targets.forEach(expression); statement.values.forEach(expression); }
    else if (statement.type === "expression") expression(statement.expression);
    else if (statement.type === "return") statement.values.forEach(expression);
    else if (statement.type === "functionDeclaration") { expression(statement.target); expression(statement.value); }
    else if (statement.type === "if") { statement.branches.forEach((branch) => { expression(branch.condition); collectNames(branch.body, names); }); collectNames(statement.otherwise, names); }
    else if (statement.type === "while") { expression(statement.condition); collectNames(statement.body, names); }
    else if (statement.type === "repeat") { collectNames(statement.body, names); expression(statement.condition); }
    else if (statement.type === "do") collectNames(statement.body, names);
  }
}

function renameLocals(body: LuaStatement[]): void {
  const used = new Set<string>(RESERVED);
  collectNames(body, used);
  let next = 0;
  const fresh = () => {
    let candidate = "";
    do { candidate = "_O" + (next++).toString(36); } while (used.has(candidate));
    used.add(candidate);
    return candidate;
  };
  const scopes: Scope[] = [new Map()];
  const push = () => scopes.push(new Map());
  const pop = () => { scopes.pop(); };
  const resolve = (name: string) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const found = scopes[i].get(name);
      if (found) return found;
    }
    return name;
  };
  const declare = (name: string) => {
    const renamed = fresh();
    scopes[scopes.length - 1].set(name, renamed);
    return renamed;
  };

  const visitExpression = (node: LuaExpression): void => {
    if (node.type === "identifier") node.name = resolve(node.name);
    else if (node.type === "unary") visitExpression(node.argument);
    else if (node.type === "binary") { visitExpression(node.left); visitExpression(node.right); }
    else if (node.type === "index") { visitExpression(node.object); visitExpression(node.key); }
    else if (node.type === "member") visitExpression(node.object);
    else if (node.type === "call") { visitExpression(node.callee); node.arguments.forEach(visitExpression); }
    else if (node.type === "methodCall") { visitExpression(node.object); node.arguments.forEach(visitExpression); }
    else if (node.type === "table") node.fields.forEach((field) => { if (field.key) visitExpression(field.key); visitExpression(field.value); });
    else if (node.type === "function") visitFunction(node);
  };

  const visitFunction = (fn: Extract<LuaExpression, { type: "function" }>) => {
    push();
    fn.parameters = fn.parameters.map(declare);
    visitBlock(fn.body, false);
    pop();
  };

  const visitBlock = (statements: LuaStatement[], createScope = true) => {
    if (createScope) push();
    for (const statement of statements) {
      if (statement.type === "local") {
        statement.values.forEach(visitExpression);
        statement.names = statement.names.map(declare);
      } else if (statement.type === "localFunction") {
        const renamed = declare(statement.name);
        statement.name = renamed;
        visitFunction(statement.value);
      } else if (statement.type === "assignment") {
        statement.targets.forEach(visitExpression);
        statement.values.forEach(visitExpression);
      } else if (statement.type === "expression") visitExpression(statement.expression);
      else if (statement.type === "return") statement.values.forEach(visitExpression);
      else if (statement.type === "functionDeclaration") {
        visitExpression(statement.target);
        visitFunction(statement.value);
      } else if (statement.type === "if") {
        statement.branches.forEach((branch) => { visitExpression(branch.condition); visitBlock(branch.body); });
        visitBlock(statement.otherwise);
      } else if (statement.type === "while") {
        visitExpression(statement.condition); visitBlock(statement.body);
      } else if (statement.type === "repeat") {
        push(); visitBlock(statement.body, false); visitExpression(statement.condition); pop();
      } else if (statement.type === "do") visitBlock(statement.body);
      else if (statement.type === "numericFor") {
        visitExpression(statement.initial); visitExpression(statement.limit); if (statement.step) visitExpression(statement.step);
        push(); statement.name = declare(statement.name); visitBlock(statement.body, false); pop();
      } else if (statement.type === "genericFor") {
        statement.values.forEach(visitExpression);
        push(); statement.names = statement.names.map(declare); visitBlock(statement.body, false); pop();
      }
    }
    if (createScope) pop();
  };

  visitBlock(body, false);
}

function printExpression(node: LuaExpression): string {
  switch (node.type) {
    case "nil": case "boolean": case "number": case "string": return node.value;
    case "identifier": return node.name;
    case "vararg": return "...";
    case "unary": return node.operator === "not" ? "(not " + printExpression(node.argument) + ")" : "(" + node.operator + printExpression(node.argument) + ")";
    case "binary": return "(" + printExpression(node.left) + node.operator + printExpression(node.right) + ")";
    case "index": return printExpression(node.object) + "[" + printExpression(node.key) + "]";
    case "member": return printExpression(node.object) + "." + node.name;
    case "call": return printExpression(node.callee) + "(" + node.arguments.map(printExpression).join(",") + ")";
    case "methodCall": return printExpression(node.object) + ":" + node.method + "(" + node.arguments.map(printExpression).join(",") + ")";
    case "table": return "{" + node.fields.map((field) => field.key ? "[" + printExpression(field.key) + "]=" + printExpression(field.value) : printExpression(field.value)).join(",") + "}";
    case "function": return "function(" + node.parameters.join(",") + (node.vararg ? (node.parameters.length ? ",..." : "...") : "") + ")" + printBlock(node.body) + " end";
  }
}

function printStatement(statement: LuaStatement): string {
  switch (statement.type) {
    case "empty": return ";";
    case "break": return "break";
    case "return": return "return" + (statement.values.length ? " " + statement.values.map(printExpression).join(",") : "");
    case "expression": return printExpression(statement.expression);
    case "assignment": return statement.targets.map(printExpression).join(",") + "=" + statement.values.map(printExpression).join(",");
    case "local": return "local " + statement.names.join(",") + (statement.values.length ? "=" + statement.values.map(printExpression).join(",") : "");
    case "localFunction": return "local function " + statement.name + printExpression(statement.value).slice("function".length);
    case "functionDeclaration": return "function " + printExpression(statement.target) + printExpression(statement.value).slice("function".length);
    case "if": return statement.branches.map((branch, index) => (index ? "elseif " : "if ") + printExpression(branch.condition) + " then" + printBlock(branch.body)).join(" ") + (statement.otherwise.length ? " else" + printBlock(statement.otherwise) : "") + " end";
    case "while": return "while " + printExpression(statement.condition) + " do" + printBlock(statement.body) + " end";
    case "repeat": return "repeat" + printBlock(statement.body) + " until " + printExpression(statement.condition);
    case "do": return "do" + printBlock(statement.body) + " end";
    case "numericFor": return "for " + statement.name + "=" + printExpression(statement.initial) + "," + printExpression(statement.limit) + (statement.step ? "," + printExpression(statement.step) : "") + " do" + printBlock(statement.body) + " end";
    case "genericFor": return "for " + statement.names.join(",") + " in " + statement.values.map(printExpression).join(",") + " do" + printBlock(statement.body) + " end";
    case "label": return "::" + statement.name + "::";
    case "goto": return "goto " + statement.name;
  }
}

function printBlock(body: LuaStatement[]): string {
  return body.map(printStatement).join(";");
}

export type ObscuraLuaResult = { output: string; tokenCount: number; renamedLocals: boolean };

export function obfuscateLua(source: string, rename = true): ObscuraLuaResult {
  const lexical = lexLua(source);
  if (lexical.errors.length) {
    const first = lexical.errors[0];
    throw new Error(`Lua lexer error at ${first.line}:${first.column}: ${first.message}`);
  }
  const parsed = parseLua(lexical.tokens);
  if (parsed.errors.length) {
    const first = parsed.errors[0];
    throw new Error(`Lua parser error at ${first.token.line}:${first.token.column}: ${first.message}`);
  }
  if (rename) renameLocals(parsed.body);
  return { output: printBlock(parsed.body), tokenCount: lexical.tokens.length - 1, renamedLocals: rename };
}
