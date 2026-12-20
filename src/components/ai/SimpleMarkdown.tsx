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
          className="rounded bg-slate-100 px-1.5 py-0.5 text-[12px] font-semibold text-slate-800"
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

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(line.trim());
}

export function SimpleMarkdown({ content }: { content: string }) {
  const rawLines = content.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const line = rawLine.trim();

    if (!line) {
      nodes.push(<div key={`sp-${i}`} className="h-1" />);
      i += 1;
      continue;
    }

    // Markdown pipe table support
    if (
      line.includes("|") &&
      i + 1 < rawLines.length &&
      isTableSeparator(rawLines[i + 1])
    ) {
      const headers = parseTableRow(line);
      const bodyRows: string[][] = [];
      let j = i + 2;
      while (j < rawLines.length && rawLines[j].trim().includes("|")) {
        bodyRows.push(parseTableRow(rawLines[j]));
        j += 1;
      }
      nodes.push(
        <div
          key={`tbl-${i}`}
          className="overflow-x-auto rounded-xl border border-slate-200 my-2"
        >
          <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
            <thead className="bg-slate-50">
              <tr>
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3 py-2 text-left font-bold text-slate-700"
                  >
                    {renderInlineBoldAndCode(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-slate-700">
                      {renderInlineBoldAndCode(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      i = j;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      nodes.push(<hr key={`hr-${i}`} className="border-slate-200 my-2" />);
      i += 1;
      continue;
    }

    if (line.startsWith("# ")) {
      nodes.push(
        <h1
          key={`h1-${i}`}
          className="text-lg sm:text-xl font-extrabold text-slate-900 pt-2 pb-1 border-b border-slate-200"
        >
          {renderInlineBoldAndCode(line.slice(2))}
        </h1>
      );
      i += 1;
      continue;
    }

    if (line.startsWith("## ")) {
      nodes.push(
        <h2
          key={`h2-${i}`}
          className="text-base sm:text-lg font-extrabold text-slate-900 pt-2 pb-1 border-b border-slate-200"
        >
          {renderInlineBoldAndCode(line.slice(3))}
        </h2>
      );
      i += 1;
      continue;
    }

    if (line.startsWith("### ")) {
      nodes.push(
        <h3
          key={`h3-${i}`}
          className="text-sm sm:text-base font-bold text-slate-900 pt-2"
        >
          {renderInlineBoldAndCode(line.slice(4))}
        </h3>
      );
      i += 1;
      continue;
    }

    if (line.startsWith("- ") || line.startsWith("* ")) {
      const isIndented = rawLine.startsWith("  ");
      nodes.push(
        <div
          key={`li-${i}`}
          className={`flex items-start gap-2 ${isIndented ? "ml-5" : "ml-1"}`}
        >
          <span className="text-slate-400 font-bold mt-0.5">•</span>
          <span className="flex-1">
            {renderInlineBoldAndCode(line.slice(2))}
          </span>
        </div>
      );
      i += 1;
      continue;
    }

    const numberedMatch = line.match(/^(\d+)\.\s+(.*)$/);
    if (numberedMatch) {
      nodes.push(
        <div key={`ol-${i}`} className="flex items-start gap-2 ml-1">
          <span className="font-bold text-slate-700 shrink-0">
            {numberedMatch[1]}.
          </span>
          <span className="flex-1">
            {renderInlineBoldAndCode(numberedMatch[2])}
          </span>
        </div>
      );
      i += 1;
      continue;
    }

    nodes.push(<p key={`p-${i}`}>{renderInlineBoldAndCode(line)}</p>);
    i += 1;
  }

  return (
    <div className="space-y-2 text-sm text-slate-800 leading-relaxed">
      {nodes}
    </div>
  );
}
