import { useState, type ReactNode } from 'react';

/** Where a link or picture may point: a file you attached, or an address on the web. Anything else is shown as text. */
const target = (url: string) => (/^attachment:\d+$/.test(url) ? `/api/files/${url.slice(11)}` : /^https?:\/\//i.test(url) ? url : null);

function Picture({ src, alt }: { src: string; alt: string }) {
  const [gone, setGone] = useState(false);
  if (gone) return <span className="muted">[{alt || 'picture'}: this file was removed]</span>;
  return <a href={src} target="_blank" rel="noreferrer" className="picture"><img src={src} alt={alt} onError={() => setGone(true)} /></a>;
}

const INLINE = /(`[^`]+`)|(!?\[[^\]\n]*\]\([^\s()]*(?:\([^\s()]*\)[^\s()]*)*\))|(\*\*(?=\S)(?:[^*]|\*(?!\*))+\*\*)|(~~(?=\S)[^~]+~~)|((?<![\w*])\*(?=[^\s*])[^*\n]*[^\s*]\*(?![\w*])|(?<![\w*])\*[^\s*]\*(?![\w*]))|((?<!\w)_(?=[^\s_])[^_\n]*[^\s_]_(?!\w)|(?<!\w)_[^\s_]_(?!\w))|(https?:\/\/[^\s<>"'`)\]]*[^\s<>"'`)\].,;:!?])/;

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  for (let n = 0; s; n++) {
    const m = s.match(INLINE);
    if (!m) { out.push(s); break; }
    if (m.index) out.push(s.slice(0, m.index));
    const t = m[0];
    s = s.slice(m.index! + t.length);
    if (m[1]) out.push(<code key={n}>{t.slice(1, -1)}</code>);
    else if (m[2]) {
      const pic = t[0] === '!', mid = t.indexOf(']('), label = t.slice(pic ? 2 : 1, mid), url = t.slice(mid + 2, -1), to = target(url);
      if (pic && to?.startsWith('/')) out.push(<Picture key={n} src={to} alt={label} />);
      else if (to) out.push(<a key={n} href={to} target="_blank" rel="noreferrer">{label ? inline(label) : url}</a>);
      else out.push(<span key={n} title={url}>{label ? inline(label) : url}</span>);
    } else if (m[3]) out.push(<strong key={n}>{inline(t.slice(2, -2))}</strong>);
    else if (m[4]) out.push(<s key={n}>{inline(t.slice(2, -2))}</s>);
    else if (m[5] || m[6]) out.push(<em key={n}>{inline(t.slice(1, -1))}</em>);
    else out.push(<a key={n} href={t} target="_blank" rel="noreferrer">{t}</a>);
  }
  return out;
}

const ITEM = /^(\s*)(?:([-*+])|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(```+|~~~+)\s*([\w+-]*)/;
const depth = (l: string) => l.length - l.trimStart().length;
const starts = (l: string) => ITEM.test(l) || FENCE.test(l) || /^#{1,6}\s/.test(l) || /^\s*>/.test(l) || /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l);

function blocks(lines: string[], fold = false): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i], key = i;
    if (!l.trim()) { i++; continue; }
    const fence = l.match(FENCE);
    if (fence) {
      const pad = depth(l), body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i].slice(Math.min(pad, depth(lines[i]))));
      i++;
      const pre = <pre key={key}>{body.join('\n')}</pre>;
      // Roles answer the app in JSON. What it says is already on the page, so it stays folded.
      out.push(fold && fence[2] === 'json' ? <details key={key} className="answer"><summary>Answer to the factory</summary>{pre}</details> : pre);
      continue;
    }
    const head = l.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (head) { out.push(<h3 key={key} className={`h${Math.min(3, head[1].length)}`}>{inline(head[2])}</h3>); i++; continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push(<hr key={key} />); i++; continue; }
    if (/^\s*>/.test(l)) {
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ''));
      out.push(<blockquote key={key}>{blocks(body)}</blockquote>);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (r: string) => r.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));
      const top = cells(l), rows: string[][] = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(<div key={key} className="scroll"><table><thead><tr>{top.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const first = l.match(ITEM);
    if (first) {
      const base = depth(l), bullets = !!first[2], items: ReactNode[] = [];
      const from = Number(l.trim().match(/^\d+/)?.[0] ?? 1);
      while (i < lines.length) {
        const m = lines[i].match(ITEM);
        if (!m || depth(lines[i]) > base + 1 || !!m[2] !== bullets) break;
        const text = [m[3]], rest: string[] = [];
        for (i++; i < lines.length; i++) {
          const x = lines[i];
          if (!x.trim()) { if (depth(lines[i + 1] ?? '') > base + 1 && lines[i + 1]?.trim()) { rest.push(''); continue; } break; }
          if (depth(x) <= base + (starts(x) ? 1 : 0)) break;
          if (rest.length || starts(x)) rest.push(x); else text.push(x.trim());
        }
        const box = text[0].match(/^\[([ xX])\]\s+/);
        if (box) text[0] = text[0].slice(box[0].length);
        const pad = Math.min(...rest.filter((r) => r.trim()).map(depth));
        items.push(<li key={i} className={box ? 'todo' : undefined}>{box && <input type="checkbox" checked={box[1] !== ' '} readOnly disabled aria-label={box[1] === ' ' ? 'Not done' : 'Done'} />}<div>{inline(text.join(' '))}{rest.length > 0 && blocks(rest.map((r) => r.slice(pad)))}</div></li>);
        // One empty line between two items does not end the list.
        if (!lines[i]?.trim() && ITEM.test(lines[i + 1] ?? '') && depth(lines[i + 1]) <= base + 1 && !!lines[i + 1].match(ITEM)![2] === bullets) i++;
      }
      out.push(bullets ? <ul key={key}>{items}</ul> : <ol key={key} start={from}>{items}</ol>);
      continue;
    }
    const para: string[] = [];
    do { para.push(lines[i]); i++; } while (i < lines.length && lines[i].trim() && !starts(lines[i]));
    out.push(<p key={key}>{para.map((x, j) => <span key={j}>{j > 0 && <br />}{inline(x)}</span>)}</p>);
  }
  return out;
}

/** Markdown for what you write and what agents answer. Builds elements, never HTML strings. */
export const Md = ({ text, fold }: { text: string; fold?: boolean }) => <div className="md">{blocks(text.replace(/\r/g, '').split('\n'), fold)}</div>;
