// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';

interface RichTraceTextProps {
  text: string;
  className?: string;
}

/**
 * XSS-safe lightweight inline formatter for System 2 reasoning traces.
 * Supports `**bold**`, `` `code` ``, bullet lists (`- `, `* `, `• `), and numbered lines.
 * Zero `dangerouslySetInnerHTML`.
 */
function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-[var(--ink-primary)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="font-mono text-[10px] px-1 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--accent-teal)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
    idx += 1;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export const RichTraceText: React.FC<RichTraceTextProps> = ({ text, className = '' }) => {
  const lines = text.split(/\r?\n/);

  return (
    <div className={`space-y-1 text-[11px] leading-relaxed text-[var(--ink-secondary)] break-words ${className}`}>
      {lines.map((rawLine, lineIdx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return <div key={`sp-${lineIdx}`} className="h-1" />;

        const bulletMatch = trimmed.match(/^([-*•]|\d+\.)\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={`li-${lineIdx}`} className="flex items-start gap-1.5 pl-1">
              <span className="font-mono text-[10px] text-[var(--accent-teal)] shrink-0 mt-0.5">
                {bulletMatch[1] === '-' || bulletMatch[1] === '*' ? '•' : bulletMatch[1]}
              </span>
              <span className="min-w-0 flex-1">{renderInline(bulletMatch[2], `l${lineIdx}`)}</span>
            </div>
          );
        }

        return <p key={`p-${lineIdx}`}>{renderInline(trimmed, `p${lineIdx}`)}</p>;
      })}
    </div>
  );
};
