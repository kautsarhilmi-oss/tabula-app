import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export interface MarkdownTextProps {
  content: string;
}

function replaceLatexTokens(expr: string): string {
  return expr
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\mathbf\{([^}]*)\}/g, '$1')
    .replace(/\\textit\{([^}]*)\}/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1 / $2)')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\le(?:q)?\b/g, '≤')
    .replace(/\\ge(?:q)?\b/g, '≥')
    .replace(/\\ne(?:q)?\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\times\b/g, '×')
    .replace(/\\pm\b/g, '±')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\rightarrow\b|\\to\b/g, '→')
    .replace(/\\sim\b/g, '~')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\Sigma\b/g, 'Σ')
    .replace(/\\mu_A\b/g, 'μ_A')
    .replace(/\\mu_B\b/g, 'μ_B')
    .replace(/\\mu_1\b/g, 'μ₁')
    .replace(/\\mu_2\b/g, 'μ₂')
    .replace(/\\mu_0\b/g, 'μ₀')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\sigma_A\b/g, 'σ_A')
    .replace(/\\sigma_B\b/g, 'σ_B')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\epsilon\b|\\varepsilon\b/g, 'ε')
    .replace(/\\rho\b/g, 'ρ')
    .replace(/\\chi\^2\b/g, 'χ²')
    .replace(/\bH_0\b/g, 'H₀')
    .replace(/\bH_1\b/g, 'H₁')
    .replace(/\bH_a\b/g, 'Hₐ')
    .replace(/\bp_\{?adj\}?\b/g, 'p_adj')
    .replace(/\bR\^2\b/g, 'R²')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
    .replace(/\\_/g, '_')
    .replace(/\\%/g, '%');
}

export function cleanLatexMathInMarkdown(raw: string): string {
  // 1. Convert display math $$ ... $$ into clean block text
  let result = raw.replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner: string) => {
    return replaceLatexTokens(inner.trim());
  });

  // 2. Convert inline math $ ... $ (single line, non-empty, not starting with space+digit like currency "$ 100")
  result = result.replace(/\$([^\r\n$]+?)\$/g, (fullMatch, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed) return fullMatch;
    return replaceLatexTokens(trimmed);
  });

  // 3. Also clean any remaining bare LaTeX commands (\le, \ge, \neq, \mu, \Delta, etc.) outside $...$
  result = replaceLatexTokens(result);

  return result;
}

export function MarkdownText({ content }: MarkdownTextProps): React.ReactElement | null {
  const normalizedContent = useMemo(() => cleanLatexMathInMarkdown(content), [content]);

  if (!normalizedContent.trim()) {
    return null;
  }

  return (
    <div
      className="markdown-body"
      style={{ lineHeight: 1.68, fontSize: '14px', color: 'var(--text-body)' }}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{normalizedContent}</ReactMarkdown>
    </div>
  );
}
