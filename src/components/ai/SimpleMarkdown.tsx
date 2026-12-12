"use client";

import React from "react";

function renderInlineBoldAndCode(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-bold text-slate-900">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-slate-100 px-1.5 py-0.5 text-[12px] font-semibold text-blue-800"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      return (
        <em key={i} className="italic text-slate-700">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

export function SimpleMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);

  return (
    <div className="space-y-2 text-sm text-slate-800 leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (line.startsWith("## ")) {
          return (
            <h2
              key={idx}
              className="text-base sm:text-lg font-extrabold text-slate-900 pt-2 pb-1 border-b border-slate-200"
            >
              {renderInlineBoldAndCode(line.slice(3))}
            </h2>
          );
        }

        if (line.startsWith("### ")) {
          return (
            <h3
              key={idx}
              className="text-sm sm:text-base font-extrabold text-blue-800 pt-2"
            >
              {renderInlineBoldAndCode(line.slice(4))}
            </h3>
          );
        }

        if (line.startsWith("- ") || line.startsWith("* ")) {
          const isIndented = rawLine.startsWith("  ");
          return (
            <div
              key={idx}
              className={`flex items-start gap-2 ${isIndented ? "ml-5" : "ml-1"}`}
            >
              <span className="text-blue-600 font-bold mt-0.5">•</span>
              <span className="flex-1">
                {renderInlineBoldAndCode(line.slice(2))}
              </span>
            </div>
          );
        }

        const numberedMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 ml-1">
              <span className="font-bold text-slate-700 shrink-0">
                {numberedMatch[1]}.
              </span>
              <span className="flex-1">
                {renderInlineBoldAndCode(numberedMatch[2])}
              </span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineBoldAndCode(line)}</p>;
      })}
    </div>
  );
}
