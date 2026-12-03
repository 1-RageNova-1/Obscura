"use client";

import { useState } from "react";

const languages = ["Lua", "Luau", "Python", "JavaScript"];

export default function Home() {
  const [language, setLanguage] = useState("Lua");
  const [code, setCode] = useState("");
  const [output, setOutput] = useState("");
  const [level, setLevel] = useState("Maximum");
  const [status, setStatus] = useState("");

  async function copyOutput() {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setStatus("Code copié dans le presse-papiers.");
  }

  function downloadOutput() {
    if (!output) return;

    const extensions: Record<string, string> = {
      Lua: "lua",
      Luau: "lua",
      Python: "py",
      JavaScript: "js",
    };

    const blob = new Blob([output], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `obscura-output.${extensions[language]}`;
    link.click();

    URL.revokeObjectURL(url);
  }

  async function startObfuscation() {
    if (!code.trim()) {
      setStatus("Please enter source code first.");
      return;
    }

    setOutput("");
    setStatus("Processing source code...");

    try {
      const response = await fetch("/api/obfuscate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code,
          language,
          level,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Obfuscation failed.");
      }

      setOutput(result.output);

      setStatus(
        result.warning
          ? `Obfuscation completed. ${result.warning}`
          : `Successfully obfuscated with ${result.engine}.`,
      );
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "An unexpected error occurred.",
      );
    }
  }
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">O</div>
          <div>
            <div className="brand-name">obscura</div>
            <div className="brand-version">DEVELOPER TOOLS</div>
          </div>
        </div>

        <div className="sidebar-section">WORKSPACE</div>

        <button className="nav-item active">
          <span>⌘</span> Obfuscator
        </button>
        <button className="nav-item">
          <span>◷</span> History
          <span className="nav-soon">SOON</span>
        </button>
        <button className="nav-item">
          <span>▤</span> Projects
          <span className="nav-soon">SOON</span>
        </button>

        <div className="sidebar-section tools-section">PREFERENCES</div>

        <button className="nav-item">
          <span>⚙</span> Settings
          <span className="nav-soon">SOON</span>
        </button>

        <div className="sidebar-bottom">
          <div className="user-card">
            <div className="avatar">A</div>
            <div className="user-info">
              <strong>Guest user</strong>
              <span>Free workspace</span>
            </div>
            <span className="user-menu">···</span>
          </div>
          <div className="sidebar-footer">OBSCURA © 2026</div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>Obfuscator</strong>
          </div>
          <div className="topbar-right">
            <span className="connection">
              <span className="status-dot" /> Local workspace
            </span>
            <button className="profile-button">A</button>
          </div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">CODE PROTECTION</div>
              <h1>Obfuscator</h1>
              <p>Transform your source code into protected code.</p>
            </div>
            <div className="engine-badge">
              <span className="status-dot muted" />
              Engine setup
            </div>
          </div>

          <section className="language-section">
            <div className="section-label">SELECT LANGUAGE</div>
            <div className="language-list">
              {languages.map((item) => (
                <button
                  key={item}
                  onClick={() => {
                    setLanguage(item);
                    setOutput("");
                    setStatus("");
                  }}
                  className={`language-button ${language === item ? "selected" : ""}`}
                >
                  <span className="language-symbol">
                    {item === "Lua" || item === "Luau"
                      ? "◈"
                      : item === "Python"
                        ? "⌘"
                        : "JS"}
                  </span>
                  {item}
                  {language === item && <span className="selected-mark">✓</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="workspace">
            <div className="editor-card">
              <div className="panel-header">
                <div className="panel-title">
                  <span className="file-icon">{"</>"}</span>
                  Source code
                  <span className="file-tag">{language}</span>
                </div>
                <button
                  className="clear-button"
                  onClick={() => {
                    setCode("");
                    setStatus("");
                  }}
                >
                  Clear
                </button>
              </div>

              <textarea
                className="code-editor"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder={`-- Paste your ${language} code here...\n\n`}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
              />

              <div className="editor-footer">
                <span>Plain text</span>
                <span>{code.length} characters</span>
              </div>
            </div>

            <div className="settings-card">
              <div className="panel-header">
                <div className="panel-title">Protection settings</div>
              </div>

              <div className="setting-content">
                <label className="setting-label" htmlFor="level">
                  Obfuscation level
                </label>
                <select
                  id="level"
                  className="level-select"
                  value={level}
                  onChange={(event) => setLevel(event.target.value)}
                >
                  <option>Basic</option>
                  <option>Standard</option>
                  <option>Advanced</option>
                  <option disabled>Maximum</option>
                </select>

                <div className="level-description">
                  {level === "Basic" && "Basic code transformation."}
                  {level === "Standard" && "Standard protection settings."}
                  {level === "Advanced" && "Stronger code transformations."}
                  {level === "Maximum" && "Maximum planned protection settings."}
                </div>

                <div className="settings-divider" />

                <div className="setting-row">
                  <div>
                    <strong>Language</strong>
                    <span>{language}</span>
                  </div>
                  <span className="setting-check">✓</span>
                </div>

                <div className="setting-row">
                  <div>
                    <strong>Engine</strong>
                    <span>Not connected</span>
                  </div>
                  <span className="engine-off">OFF</span>
                </div>

                <button
                  className="obfuscate-button"
                  onClick={startObfuscation}
                  disabled={!code.trim()}
                >
                  <span>✧</span> Obfuscate code
                </button>

                <p className="privacy-note">
                  <span>◆</span> Code is sent to the server for processing and is not saved by this endpoint.
                </p>
              </div>
            </div>
          </section>

          <section className="output-card">
            <div className="panel-header">
              <div className="panel-title">
                <span className="output-symbol">✧</span>
                Protected output
              </div>
              <div className="output-actions">
                <button onClick={copyOutput} disabled={!output}>
                  Copy
                </button>
                <button onClick={downloadOutput} disabled={!output}>
                  Download
                </button>
              </div>
            </div>

            <div className="output-content">
              {output ? (
                <pre>{output}</pre>
              ) : (
                <div className="empty-output">
                  <div className="empty-icon">{"</>"}</div>
                  <strong>Nothing here yet</strong>
                  <span>
                    Your protected code will appear here after processing.
                  </span>
                </div>
              )}
            </div>
          </section>

          {status && <div className="status-message">{status}</div>}

          <footer className="page-footer">
            <span>OBSCURA <span className="footer-separator">·</span> CODE PROTECTION PLATFORM</span>
            <span>VERSION 0.1.0</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
