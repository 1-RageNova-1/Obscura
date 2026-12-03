import { NextRequest, NextResponse } from "next/server";
import { obfuscateLua } from "@/lib/obscura/lua/obfuscate";

const MAX_CODE_SIZE = 500_000;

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
      return NextResponse.json({ error: `The ${language} engine is not connected yet.` }, { status: 501 });
    }

    if (!["Basic", "Standard", "Advanced"].includes(level)) {
      return NextResponse.json({ error: "This protection level is not available yet." }, { status: 400 });
    }

    const result = obfuscateLua(code, level !== "Basic");

    return NextResponse.json({
      output: result.output,
      language,
      level,
      engine: "Obscura Lua AST v1",
      stats: {
        tokens: result.tokenCount,
        renamedLocals: result.renamedLocals,
        encodedStrings: true,
      },
      warning: language === "Luau"
        ? "Luau support is currently limited to the Lua syntax implemented by this parser. Test the output in Roblox Studio before using it."
        : "This is the first AST obfuscation pass. It renames local variables and encodes simple string literals; it is not yet resistant to a determined reverse engineer.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown processing error.";
    return NextResponse.json({ error: `Obscura could not process this source: ${message}` }, { status: 422 });
  }
}
