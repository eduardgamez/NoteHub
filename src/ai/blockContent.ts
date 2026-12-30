import type { BlockType } from '../types';

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (value: string) => escape(value).split(/(`[^`]+`)/g).map((part) => /^`[^`]+`$/.test(part) ? `<code>${part.slice(1, -1)}</code>`
  : part.replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?![*\w])/g, '$1<em>$2</em>')).join('');

function markdownToHtml(text: string): string {
  const html: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let code: string[] | null = null;
  const closeList = () => { if (list) html.push(`</${list}>`); list = null; };
  for (const line of text.replace(/\r\n/g, '\n').trim().split('\n')) {
    if (/^\s*```/.test(line)) {
      if (code) { html.push(`<pre>${escape(code.join('\n'))}</pre>`); code = null; } else { closeList(); code = []; }
      continue;
    }
    if (code) { code.push(line); continue; }
    const item = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.+)$/);
    if (item) {
      const kind = item[1] ? 'ul' : 'ol';
      if (list !== kind) { closeList(); html.push(`<${kind}>`); list = kind; }
      html.push(`<li>${inline(item[2])}</li>`);
      continue;
    }
    closeList();
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) html.push(`<h${Math.min(3, heading[1].length)}>${inline(heading[2])}</h${Math.min(3, heading[1].length)}>`);
    else html.push(`<p>${line.trim() ? inline(line) : '<br>'}</p>`);
  }
  closeList();
  if (code) html.push(`<pre>${escape(code.join('\n'))}</pre>`);
  return html.join('');
}

function withoutScripts(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  body.querySelectorAll('script,iframe,object,embed,link,style,meta,base,form').forEach((node) => node.remove());
  body.querySelectorAll('*').forEach((node) => [...node.attributes].forEach(({ name, value }) => {
    if (/^on/i.test(name) || name === 'srcdoc' || [...value].filter((letter) => letter > ' ').join('').toLowerCase().startsWith('javascript:')) node.removeAttribute(name);
  }));
  return body.innerHTML;
}

/** Documents store HTML, but models often answer with plain text or Markdown, which would lose its lines. */
export function richBlockContent(content: string): string {
  return /<\/?(?:p|div|br|h[1-6]|ul|ol|li|b|strong|i|em|u|s|span|font|mark|a|code|pre|blockquote|table|tr|td|th|img)(?:\s[^>]*)?\/?>/i.test(content) ? withoutScripts(content) : markdownToHtml(content);
}

/** Lists of rows are saved as JSON; anything else would leave the block empty. */
export function validBlockContent(type: BlockType, content: unknown): content is string {
  if (typeof content !== 'string') return false;
  if (type === 'image' || type === 'drawing') return false;
  if (type !== 'table' && type !== 'checklist') return true;
  try {
    const rows: unknown = JSON.parse(content);
    return Array.isArray(rows) && rows.every((row) => type === 'table' ? Array.isArray(row) : typeof row === 'object' && row !== null && typeof (row as { text?: unknown }).text === 'string');
  } catch { return false; }
}
