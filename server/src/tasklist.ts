/** One task per line. Indented lines belong to the task above them. */
export function parseList(text: string): { title: string; body: string }[] {
  const out: { title: string; lines: string[] }[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    // Empty lines matter inside the details, for example between paragraphs or in a block of code.
    if (!raw.trim()) { out.at(-1)?.lines.push(''); continue; }
    const line = raw.trim().replace(/^(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '');
    if (/^\s{2,}|^\t/.test(raw) && out.length) out.at(-1)!.lines.push(raw.replaceAll('\t', '    ').trimEnd());
    else if (line) out.push({ title: line, lines: [] });
  }
  return out.map(({ title, lines }) => {
    // Only the indentation that all details share is removed, so nested lists and code keep their shape.
    const pad = Math.min(...lines.filter(Boolean).map((l) => l.length - l.trimStart().length));
    return { title, body: lines.map((l) => l.slice(pad)).join('\n').trim() };
  });
}
