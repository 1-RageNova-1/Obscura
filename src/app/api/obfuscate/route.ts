import { NextRequest, NextResponse } from "next/server";
import { obfuscateLuaVm } from "@/lib/obscura/lua/vm";

const MAX_CODE_SIZE = 500_000;
const LEVELS = ["Basic", "Standard", "Advanced", "Maximum"];

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const code = body?.code;
    const language = body?.language;
    const level = body?.level;

    if (typeof code !== "string" || !code.trim()) {
      return NextResponse.json({ error: "Please provide source code." }, { status: 400 });
    }

    if (Buffer.byteLength(code, "utf8") > MAX_CODE_SIZE) {
      return NextResponse.json({ error: "Source code exceeds the 500 KB limit." }, { status: 413 });
    }

    if (language !== "Lua" && language !== "Luau") {
      return NextResponse.json({ error: "The " + String(language) + " engine is not connected yet." }, { status: 501 });
    }

    if (!LEVELS.includes(level)) {
      return NextResponse.json({ error: "Unknown protection level." }, { status: 400 });
    }

    const result = obfuscateLuaVm(code);

    return NextResponse.json({
      output: result.output,
      language,
      level,
      engine: "Obscura Bytecode VM",
      stats: {
        tokens: result.tokenCount,
        instructions: result.instructionCount,
        encryptedConstants: result.constantCount,
        virtualized: result.virtualized,
      },
      warning: "All four UI levels currently use the same VM core. This build supports expressions, calls, local variables, assignments, tables, if/while/repeat/do blocks and break. Function declarations, for loops, varargs and full Luau syntax are not implemented yet. Test output in your target Lua/Luau runtime before deployment.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown processing error.";
    return NextResponse.json({ error: "Obscura could not process this source: " + message }, { status: 422 });
  }
}
