import { NextRequest, NextResponse } from "next/server";
import { createRequire } from "node:module";


const require = createRequire(`${process.cwd()}/package.json`);

type LuaFormat = {
  Minify: (
    code: string,
    options: {
      RenameVariables: boolean;
      RenameGlobals: boolean;
      SolveMath: boolean;
    },
  ) => string;
};

const luaFormat = require("lua-format") as LuaFormat;

const MAX_CODE_SIZE = 500_000;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const code = body?.code;
    const language = body?.language;
    const level = body?.level;

    if (typeof code !== "string" || !code.trim()) {
      return NextResponse.json(
        { error: "Please provide source code." },
        { status: 400 },
      );
    }

    if (Buffer.byteLength(code, "utf8") > MAX_CODE_SIZE) {
      return NextResponse.json(
        { error: "Source code exceeds the 500 KB limit." },
        { status: 413 },
      );
    }

    if (language !== "Lua" && language !== "Luau") {
      return NextResponse.json(
        { error: `The ${language} engine is not connected yet.` },
        { status: 501 },
      );
    }

    if (!["Basic", "Standard", "Advanced"].includes(level)) {
      return NextResponse.json(
        { error: "This protection level is not available yet." },
        { status: 400 },
      );
    }

    const options = {
      RenameVariables: level !== "Basic",
      RenameGlobals: false,
      SolveMath: level === "Advanced",
    };

    const output = luaFormat.Minify(code, options);

    if (typeof output !== "string" || !output.trim()) {
      throw new Error("The engine returned an empty result.");
    }

    return NextResponse.json({
      output,
      language,
      level,
      engine: "lua-format",
      warning:
        language === "Luau"
          ? "Luau support is partial. Test the output in Roblox Studio before using it."
          : null,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown processing error.";

    return NextResponse.json(
      {
        error: `Obfuscation failed: ${message}`,
      },
      { status: 422 },
    );
  }
}
