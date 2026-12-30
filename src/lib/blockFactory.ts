import { t } from '../i18n';
import type { BlockType, CanvasBlock } from '../types';

export function makeBlock(type: BlockType, x: number, y: number): CanvasBlock {
  const base = { id: crypto.randomUUID(), type, x, y, width: 380, height: 220, content: '' } as CanvasBlock;
  if (type === 'text') return { ...base, content: t('<h2>Idea nueva</h2><p>Empieza a escribir…</p>') };
  if (type === 'code') return { ...base, width: 500, height: 280, language: 'python', content: 'print("Hola, NoteHub")' };
  if (type === 'checklist') return { ...base, width: 330, content: JSON.stringify([{ id: crypto.randomUUID(), text: t('Primer paso'), done: false }]) };
  if (type === 'table') return { ...base, width: 480, height: 250, content: JSON.stringify([[t('Tema'), t('Estado'), t('Notas')], ['', '', ''], ['', '', '']]) };
  if (type === 'list') return { ...base, width: 340, content: t('<h3>Puntos clave</h3><ul><li>Primera idea</li><li>Segunda idea</li></ul>') };
  if (type === 'drawing') return { ...base, width: 520, height: 330, content: '' };
  return base;
}
