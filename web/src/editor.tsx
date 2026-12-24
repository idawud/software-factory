// A Markdown editor with a toolbar, a preview and attachments. What you type stays plain Markdown.
import { useEffect, useId, useRef, useState, type Dispatch, type KeyboardEvent, type ReactNode, type SetStateAction } from 'react';
import { useApp, type FileInfo } from './api.ts';
import { Md } from './md.tsx';
import { Icon } from './ui.tsx';

const MAX = 50_000_000;
const size = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} kB`);
const ref = (id: number) => new RegExp(`[ \\t]*!?\\[[^\\]\\n]*\\]\\(attachment:${id}\\)\\n?`, 'g');

async function upload(file: File, name: string): Promise<FileInfo> {
  if (file.size > MAX) throw new Error(`${name} is ${size(file.size)}. Files can be up to ${MAX / 1e6} MB. For a longer log, attach the part around the problem.`);
  let r: Response;
  try { r = await fetch(`/api/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-factory': '1', 'content-type': 'application/octet-stream' }, body: file }); }
  catch { throw new Error(`${name} could not be read. Folders cannot be attached.`); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${name} could not be attached.`);
  return data;
}

/** The files of a task, or of one that is being written. */
export function Files({ files, onRemove, waiting = [] }: { files: FileInfo[]; onRemove?: (f: FileInfo) => void; waiting?: string[] }) {
  if (!files.length && !waiting.length) return null;
  return (
    <ul className="files" aria-label="Attached files">
      {files.map((f) => (
        <li key={f.id}>
          <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" title={f.name}>
            {f.kind === 'image' ? <img src={`/api/files/${f.id}`} alt="" /> : <span className="file-icon"><Icon name="spec" /></span>}
            <span><strong>{f.name}</strong><small>{size(f.size)}</small></span>
          </a>
          {onRemove && <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f)}><Icon name="close" /></button>}
        </li>
      ))}
      {waiting.map((n, i) => <li key={`w${i}`} className="muted" role="status"><span className="file-icon"><span className="pulse" /></span><span><strong>{n}</strong><small>Attaching…</small></span></li>)}
    </ul>
  );
}

interface Props {
  label: string; hint?: ReactNode; value: string; onChange: (v: string) => void;
  files: FileInfo[]; onFiles: Dispatch<SetStateAction<FileInfo[]>>; onBusy?: (busy: boolean) => void;
  rows?: number; placeholder?: string; autoFocus?: boolean;
  /** Lines are tasks, so whatever is added goes below the task it belongs to. */
  list?: boolean; preview?: ReactNode;
}

export function Editor({ label, hint, value, onChange, files, onFiles, onBusy, rows = 9, placeholder, autoFocus, list, preview }: Props) {
  const { toast } = useApp();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState<'write' | 'preview'>('write');
  const [over, setOver] = useState(false);
  const [waiting, setWaiting] = useState<string[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => onBusy?.(waiting.length > 0), [waiting.length]); // eslint-disable-line

  /** Replaces part of the text the way typing does, so Ctrl+Z still works. */
  const put = (from: number, to: number, text: string, selFrom = from + text.length, selTo = selFrom) => {
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(from, to);
    const done = text ? document.execCommand('insertText', false, text) : from === to || document.execCommand('delete');
    if (!done) { el.setRangeText(text, from, to, 'end'); onChange(el.value); }
    el.setSelectionRange(selFrom, selTo);
  };
  const wrap = (mark: string, sample: string) => {
    const el = box.current!, { selectionStart: a, selectionEnd: b, value: v } = el, n = mark.length;
    const cut = v.slice(a, b);
    if (v.slice(a - n, a) === mark && v.slice(b, b + n) === mark) return put(a - n, b + n, cut, a - n, b - n);
    if (cut.length > 2 * n && cut.startsWith(mark) && cut.endsWith(mark)) return put(a, b, cut.slice(n, -n), a, b - 2 * n);
    const text = cut || sample;
    put(a, b, mark + text + mark, a + n, a + n + text.length);
  };
  /** Puts a mark before every selected line, or takes it away when they all have it. */
  const prefix = (make: (i: number) => string, has: RegExp) => {
    const el = box.current!, v = el.value;
    const a = v.lastIndexOf('\n', el.selectionStart - 1) + 1;
    const end = v.indexOf('\n', Math.max(a, el.selectionEnd - (el.selectionEnd > el.selectionStart && v[el.selectionEnd - 1] === '\n' ? 1 : 0)));
    const b = end < 0 ? v.length : end;
    const lines = v.slice(a, b).split('\n');
    const on = lines.every((l) => !l.trim() || has.test(l));
    let n = 0;
    const next = lines.map((l) => {
      if (!l.trim() && lines.length > 1) return l;
      const pad = l.match(/^\s*/)![0], bare = l.slice(pad.length).replace(/^(?:#{1,6}\s+|>\s?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/, '');
      return on && l.trim() ? pad + bare : pad + make(n++) + bare;
    }).join('\n');
    put(a, b, next, lines.length > 1 ? a : a + next.length, a + next.length);
  };
  const block = () => {
    const el = box.current!, { selectionStart: a, selectionEnd: b, value: v } = el;
    const before = a && v[a - 1] !== '\n' ? '\n' : '', after = v[b] && v[b] !== '\n' ? '\n' : '', pad = list ? '  ' : '';
    const cut = v.slice(a, b) || '';
    const inner = cut.split('\n').map((l) => pad + l).join('\n');
    put(a, b, `${before}${pad}\`\`\`\n${inner}\n${pad}\`\`\`${after}`, a + before.length + pad.length + 4 + pad.length, a + before.length + pad.length + 4 + inner.length);
  };
  const link = () => {
    const el = box.current!, { selectionStart: a, selectionEnd: b, value: v } = el, cut = v.slice(a, b);
    const isUrl = /^https?:\/\/\S+$/.test(cut), text = isUrl ? 'text' : cut || 'text', url = isUrl ? cut : 'https://';
    const at = isUrl ? a + 1 : a + text.length + 3;
    put(a, b, `[${text}](${url})`, at, at + (isUrl ? text.length : url.length));
  };

  const attach = async (picked: File[], pasted = false) => {
    for (const f of picked) {
      const ext = f.name.match(/\.\w+$/)?.[0] ?? '.png';
      const name = pasted && /^image\.\w+$/.test(f.name) ? `Screenshot ${new Date().toTimeString().slice(0, 8).replaceAll(':', '-')}${ext}` : f.name;
      setWaiting((w) => [...w, name]);
      try {
        const info = await upload(f, name);
        onFiles((x) => [...x, info]);
        const el = box.current;
        if (info.kind === 'image' && alive.current && el) {
          // On a line of its own, below the line you are on.
          const v = el.value, at = el.selectionEnd, end = v.indexOf('\n', at) < 0 ? v.length : v.indexOf('\n', at);
          const line = v.slice(v.lastIndexOf('\n', at - 1) + 1, end);
          put(line.trim() ? end : at, line.trim() ? end : at, `${line.trim() ? '\n' : ''}${list ? '  ' : ''}![${name.replace(/[[\]]/g, '')}](attachment:${info.id})\n`);
        }
      } catch (e) { toast((e as Error).message, true); }
      setWaiting((w) => { const i = w.indexOf(name); return w.filter((_x, j) => j !== i); });
    }
  };
  const remove = (f: FileInfo) => {
    onFiles((x) => x.filter((y) => y.id !== f.id));
    onChange(value.replace(ref(f.id), ''));
    void fetch(`/api/files/${f.id}`, { method: 'DELETE', headers: { 'x-factory': '1' } }).catch(() => {});
  };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') { e.preventDefault(); e.currentTarget.form?.requestSubmit(); return; }
    if (mod && !e.shiftKey && !e.altKey) {
      const run = { b: () => wrap('**', 'bold'), i: () => wrap('*', 'italic'), e: () => wrap('`', 'code'), k: link }[e.key.toLowerCase()];
      if (run) { e.preventDefault(); run(); }
      return;
    }
    const el = e.currentTarget;
    if (e.key !== 'Enter' || e.shiftKey || el.selectionStart !== el.selectionEnd) return;
    const at = el.selectionStart, from = el.value.lastIndexOf('\n', at - 1) + 1, line = el.value.slice(from, at);
    const m = line.match(/^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?(.*)$/);
    if (m) {
      e.preventDefault();
      // Enter on an empty item ends the list.
      if (!m[5].trim()) return put(from, at, m[1]);
      return put(at, at, `\n${m[1]}${/\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}${m[2].slice(-1)}` : m[2]}${m[3]}${m[4] ? '[ ] ' : ''}`);
    }
    const pad = line.match(/^\s+/)?.[0];
    if (pad && line.trim()) { e.preventDefault(); put(at, at, `\n${pad}`); }
  };

  const tool = (name: string, text: string, run: () => void) => <button type="button" className="icon-btn" title={text} aria-label={text} disabled={show === 'preview'} onMouseDown={(e) => e.preventDefault()} onClick={run}><Icon name={name} /></button>;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform), key = (k: string) => (mac ? `⌘${k}` : `Ctrl+${k}`);
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{label}</label>
      <div className={`editor${over ? ' over' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node)) setOver(false); }}
        onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void attach([...e.dataTransfer.files]); }}>
        <div className="editor-bar">
          <div className="editor-tabs" role="tablist"><button type="button" role="tab" aria-selected={show === 'write'} onClick={() => setShow('write')}>Write</button><button type="button" role="tab" aria-selected={show === 'preview'} onClick={() => setShow('preview')}>Preview</button></div>
          <div className="tools" role="toolbar" aria-label="Formatting">
            {!list && tool('heading', 'Heading', () => prefix(() => '## ', /^\s*#{1,6}\s/))}
            {tool('bold', `Bold (${key('B')})`, () => wrap('**', 'bold'))}
            {tool('italic', `Italic (${key('I')})`, () => wrap('*', 'italic'))}
            {tool('implement', `Code (${key('E')})`, () => wrap('`', 'code'))}
            {tool('block', 'Block of code or log lines', block)}
            {tool('runs', 'Bullet list', () => prefix(() => '- ', /^\s*[-*+]\s+(?!\[[ xX]\])/))}
            {tool('numbers', 'Numbered list', () => prefix((i) => `${i + 1}. `, /^\s*\d+[.)]\s/))}
            {tool('todo', 'Checklist', () => prefix(() => '- [ ] ', /^\s*[-*+]\s+\[[ xX]\]/))}
            {!list && tool('quote', 'Quote', () => prefix(() => '> ', /^\s*>/))}
            {tool('link', `Link (${key('K')})`, link)}
          </div>
          <button type="button" className="attach" onClick={() => picker.current?.click()}><Icon name="clip" />Attach files</button>
          <input ref={picker} type="file" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void attach(f); }} />
        </div>
        <textarea ref={box} id={id} hidden={show === 'preview'} autoFocus={autoFocus} rows={rows} value={value} placeholder={placeholder} onKeyDown={keys} onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length && !e.clipboardData.getData('text/plain')) { e.preventDefault(); void attach(f, true); } }} />
        {show === 'preview' && <div className="editor-preview" style={{ minHeight: `${rows * 1.5 + 1}em` }}>{!value.trim() ? <p className="muted">Nothing to show yet.</p> : preview ?? <Md text={value} />}</div>}
        <Files files={files} onRemove={remove} waiting={waiting} />
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
