import { expect, it } from 'vitest';
import { richBlockContent, validBlockContent } from './blockContent';

it('keeps the lines and formatting of plain text and Markdown', () => {
  expect(richBlockContent('# Tema 1\nPrimera **línea** con 2 * 3 * 4\n\n- uno\n- dos\n1. tres')).toBe('<h1>Tema 1</h1><p>Primera <strong>línea</strong> con 2 * 3 * 4</p><p><br></p><ul><li>uno</li><li>dos</li></ul><ol><li>tres</li></ol>');
  expect(richBlockContent('si a < b y b > c')).toBe('<p>si a &lt; b y b &gt; c</p>');
  expect(richBlockContent('```\na\n  b\n```')).toBe('<pre>a\n  b</pre>');
});
it('leaves document HTML alone except for anything that could run', () => {
  const html = '<h2>Título</h2><p style="color: red">Texto <a href="https://example.com">enlace</a></p>';
  expect(richBlockContent(html)).toBe(html);
  expect(richBlockContent('<p>a</p><img src="x" onerror="alert(1)"><script>alert(1)</script><a href="java\nscript:alert(1)">b</a>')).toBe('<p>a</p><img src="x"><a>b</a>');
});
it('rejects content that would empty a table or a checklist', () => {
  expect(validBlockContent('table', '[["a","b"]]')).toBe(true);
  expect(validBlockContent('table', 'a | b')).toBe(false);
  expect(validBlockContent('checklist', '[{"id":"1","text":"x","done":false}]')).toBe(true);
  expect(validBlockContent('checklist', '- x')).toBe(false);
  expect(validBlockContent('code', 'print(1)')).toBe(true);
});
