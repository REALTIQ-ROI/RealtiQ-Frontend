import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RichDocumentEditor, { RichDocumentView } from './RichDocumentEditor';
import { hasWysiwygContent, serializeWysiwygBody, toWysiwygBody } from './richDocumentFormat';

describe('document editor', () => {
  it('converts existing plain and block documents without losing headings, lists or tables', () => {
    expect(toWysiwygBody('First paragraph\n\nSecond paragraph').content).toHaveLength(2);
    const old = JSON.stringify({ version: 1, blocks: [
      { type: 'heading', level: 1, text: 'Inspection summary' },
      { type: 'bullet_list', items: ['Kitchen inspected'] },
      { type: 'table', rows: [['Room', 'Result'], ['Kitchen', 'Good']] },
    ] });
    const converted = toWysiwygBody(old, 'rich_text_v1');
    expect(converted.content?.map(node => node.type)).toEqual(['heading', 'bulletList', 'table']);
    expect(hasWysiwygContent(converted)).toBe(true);
    render(<RichDocumentView body={serializeWysiwygBody(converted)} format="rich_text_v2" />);
    expect(screen.getByRole('heading', { name: 'Inspection summary' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('KitchenGood');
  });

  it('offers one continuous editing surface with formatting tools', () => {
    const onChange = vi.fn();
    render(<RichDocumentEditor label="Document body" value="" onChange={onChange} />);
    expect(screen.getByRole('textbox', { name: 'Document body' })).toBeInTheDocument();
    for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Numbered list', 'Bulleted list', 'Insert link', 'Insert image', 'Insert table', 'Undo', 'Redo']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Insert table' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Document source' }));
    const source = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Saved text', marks: [{ type: 'bold' }] }] }] });
    fireEvent.change(screen.getByRole('textbox', { name: 'Document source' }), { target: { value: source } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply source' }));
    expect(onChange).toHaveBeenCalled();
    expect(JSON.parse(onChange.mock.lastCall?.[0] ?? '{}').content[0].content[0].text).toBe('Saved text');
  });
});
