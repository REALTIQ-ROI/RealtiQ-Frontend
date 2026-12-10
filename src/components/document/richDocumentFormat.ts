import type { JSONContent } from '@tiptap/core';

export const emptyWysiwygBody = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] });

export const toWysiwygBody = (body: string, format?: string): JSONContent => {
  if (format === 'rich_text_v2') {
    try { const value: JSONContent = JSON.parse(body); if (value.type === 'doc' && Array.isArray(value.content)) return value; }
    catch { /* Preserve the source as text below. */ }
  }
  if (format === 'rich_text_v1') {
    try {
      const parsed: { version: number; blocks: Array<{ type: string; text?: string; level?: number; items?: string[]; rows?: string[][] }> } = JSON.parse(body);
      if (parsed.version === 1 && Array.isArray(parsed.blocks)) return { type: 'doc', content: parsed.blocks.map((block): JSONContent => {
        if (block.type === 'heading') return { type: 'heading', attrs: { level: block.level }, content: block.text ? [{ type: 'text', text: block.text }] : [] };
        if (block.type === 'paragraph') return { type: 'paragraph', content: block.text ? [{ type: 'text', text: block.text }] : [] };
        if (block.type === 'bullet_list' || block.type === 'numbered_list') return { type: block.type === 'bullet_list' ? 'bulletList' : 'orderedList', content: (block.items || []).map(item => ({ type: 'listItem', content: [{ type: 'paragraph', content: item ? [{ type: 'text', text: item }] : [] }] })) };
        if (block.type === 'table') return { type: 'table', content: (block.rows || []).map((row, index) => ({ type: 'tableRow', content: row.map(cell => ({ type: index === 0 ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', content: cell ? [{ type: 'text', text: cell }] : [] }] })) })) };
        return { type: 'paragraph' };
      }) };
    } catch { /* Preserve the source as text below. */ }
  }
  return body.trim() ? { type: 'doc', content: body.split(/\n\s*\n/).map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) } : emptyWysiwygBody();
};

export const serializeWysiwygBody = (body: JSONContent) => JSON.stringify(body);
export const hasWysiwygContent = (body: JSONContent): boolean => {
  if (body.type === 'image') return true;
  if (body.type === 'text' && body.text?.trim()) return true;
  return Boolean(body.content?.some(hasWysiwygContent));
};
