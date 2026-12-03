import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { obfuscateLuaVm } from "../src/lib/obscura/lua/vm";

const source = [
  'local greeting = "hhelo"',
  "local count = 0",
  "while count < 1 do",
  "  print(greeting)",
  "  count = count + 1",
  "end",
].join("\n");

const result = obfuscateLuaVm(source);
assert.equal(result.virtualized, true);
assert.ok(result.instructionCount > 0);
assert.ok(!result.output.includes("print"));
assert.ok(!result.output.includes("hhelo"));
assert.ok(!result.output.includes("greeting"));
assert.ok(!result.output.includes("count"));

const outputPath = "/tmp/obscura-vm-smoke.lua";
writeFileSync(outputPath, result.output, "utf8");
const stdout = execFileSync("lua5.4", [outputPath], { encoding: "utf8" });
assert.equal(stdout.trim(), "hhelo");

process.stdout.write("Obscura VM smoke test passed.\n");
