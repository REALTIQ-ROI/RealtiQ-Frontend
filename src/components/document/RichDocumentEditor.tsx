import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { Extension, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { TextStyleKit } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { serializeWysiwygBody, toWysiwygBody } from './richDocumentFormat';
import { promptText } from '../../utils/appDialog';

const Indent = Extension.create({
  name: 'documentIndent',
  addGlobalAttributes() { return [{ types: ['paragraph', 'heading'], attributes: {
    indent: { default: 0, parseHTML: (element: HTMLElement) => Math.min(4, Math.max(0, Math.round((Number.parseInt(element.style.marginLeft, 10) || 0) / 24))),
      renderHTML: (attributes: { indent?: number }) => attributes.indent ? { style: `margin-left: ${Math.min(4, attributes.indent) * 24}px` } : {} },
  } }]; },
});

const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2] }, code: false, codeBlock: false }),
  TableKit, Image.configure({ allowBase64: true }), TextStyleKit.configure({ lineHeight: false }),
  Highlight.configure({ multicolor: true }), TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Subscript, Superscript, Indent,
];

const safeSource = (node: JSONContent): boolean => {
  if (node.type === 'image' && (typeof node.attrs?.src !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(node.attrs.src))) return false;
  for (const mark of node.marks || []) if (mark.type === 'link') {
    try { const url = new URL(mark.attrs?.href); if (url.protocol !== 'https:' || url.username || url.password) return false; }
    catch { return false; }
  }
  return (node.content || []).every(safeSource);
};

export const RichDocumentView = ({ body, format }: { body: string; format?: string }) => {
  const editor = useEditor({ extensions, content: toWysiwygBody(body, format), editable: false, immediatelyRender: false });
  useEffect(() => { if (editor) editor.commands.setContent(toWysiwygBody(body, format), { emitUpdate: false }); }, [body, editor, format]);
  return <div className="dm-document-page"><EditorContent editor={editor} aria-label="Document content" /></div>;
};

const icon = (name: string) => <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;
const tool = (title: string, text: ReactNode, run: () => void, active = false, disabled = false) =>
  <button type="button" title={title} aria-label={title} aria-pressed={active} className="dm-wysiwyg-tool" disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={run}>{text}</button>;

const Toolbar = ({ editor, onImage, onSource, sourceMode, onPrint, fullScreen, onFullScreen, onError }: {
  editor: Editor; onImage: () => void; onSource: () => void; sourceMode: boolean; onPrint: () => void;
  fullScreen: boolean; onFullScreen: () => void; onError: (message: string) => void;
}) => {
  const position = editor.state.selection.$from;
  let tableRows = 0, tableColumns = 0;
  for (let depth = position.depth; depth >= 0; depth--) if (position.node(depth).type.name === 'table') {
    tableRows = position.node(depth).childCount;
    tableColumns = position.node(depth).firstChild?.childCount || 0;
    break;
  }
  const changeIndent = (delta: number) => {
    const node = editor.isActive('heading') ? 'heading' : 'paragraph';
    const current = Number(editor.getAttributes(node).indent || 0);
    editor.chain().focus().updateAttributes(node, { indent: Math.max(0, Math.min(4, current + delta)) }).run();
  };
  const insertLink = async () => {
    const existing = editor.getAttributes('link').href as string | undefined;
    const entered = await promptText({ title: 'Add a link', label: 'Secure web link (https://)', initialValue: existing || 'https://', confirmButtonText: 'Apply link' });
    if (entered === null) return;
    if (!entered.trim()) { editor.chain().focus().unsetLink().run(); return; }
    try { const url = new URL(entered.trim()); if (url.protocol !== 'https:' || url.username || url.password) throw new Error(); editor.chain().focus().setLink({ href: url.href }).run(); onError(''); }
    catch { onError('Enter a full, secure web link beginning with https://.'); }
  };
  return <div className="dm-wysiwyg-toolbar" role="toolbar" aria-label="Document formatting tools">
    <div className="dm-wysiwyg-row">
      {tool('Bold', 'B', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
      {tool('Italic', 'I', () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'))}
      {tool('Underline', 'U̲', () => editor.chain().focus().toggleUnderline().run(), editor.isActive('underline'))}
      {tool('Strikethrough', 'S̶', () => editor.chain().focus().toggleStrike().run(), editor.isActive('strike'))}
      <span className="dm-wysiwyg-divider" />
      <label className="dm-wysiwyg-select">Font <select aria-label="Font family" value={editor.getAttributes('textStyle').fontFamily || 'Arial'} onChange={event => editor.chain().focus().setFontFamily(event.target.value).run()}><option>Arial</option><option>Segoe UI</option><option>Georgia</option><option>Courier New</option></select></label>
      <label className="dm-wysiwyg-select">Size <select aria-label="Font size" value={editor.getAttributes('textStyle').fontSize || '12pt'} onChange={event => editor.chain().focus().setFontSize(event.target.value).run()}>{['8pt', '10pt', '12pt', '14pt', '18pt', '24pt'].map(size => <option key={size}>{size}</option>)}</select></label>
      <label className="dm-wysiwyg-color">Text color<input aria-label="Text color" type="color" value={editor.getAttributes('textStyle').color || '#20262c'} onChange={event => editor.chain().focus().setColor(event.target.value).run()} /></label>
      <label className="dm-wysiwyg-color">Highlight<input aria-label="Highlight color" type="color" value={editor.getAttributes('highlight').color || '#fff2a8'} onChange={event => editor.chain().focus().toggleHighlight({ color: event.target.value }).run()} /></label>
      {tool('Subscript', 'x₂', () => editor.chain().focus().toggleSubscript().run(), editor.isActive('subscript'))}
      {tool('Superscript', 'x²', () => editor.chain().focus().toggleSuperscript().run(), editor.isActive('superscript'))}
    </div>
    <div className="dm-wysiwyg-row">
      <label className="dm-wysiwyg-select">Style <select aria-label="Paragraph style" value={editor.isActive('heading', { level: 1 }) ? 'h1' : editor.isActive('heading', { level: 2 }) ? 'h2' : 'p'} onChange={event => { const selected = event.target.value; if (selected === 'p') editor.chain().focus().setParagraph().run(); else editor.chain().focus().setHeading({ level: selected === 'h1' ? 1 : 2 }).run(); }}><option value="p">Paragraph</option><option value="h1">Heading</option><option value="h2">Subheading</option></select></label>
      {tool('Align left', icon('format_align_left'), () => editor.chain().focus().setTextAlign('left').run())}
      {tool('Align center', icon('format_align_center'), () => editor.chain().focus().setTextAlign('center').run())}
      {tool('Align right', icon('format_align_right'), () => editor.chain().focus().setTextAlign('right').run())}
      {tool('Justify', icon('format_align_justify'), () => editor.chain().focus().setTextAlign('justify').run())}
      {tool('Numbered list', icon('format_list_numbered'), () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList'))}
      {tool('Bulleted list', icon('format_list_bulleted'), () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList'))}
      {tool('Decrease indent', icon('format_indent_decrease'), () => changeIndent(-1))}
      {tool('Increase indent', icon('format_indent_increase'), () => changeIndent(1))}
      <span className="dm-wysiwyg-divider" />
      {tool('Insert link', icon('link'), insertLink, editor.isActive('link'))}
      {tool('Insert image', icon('image'), onImage, false, editor.isActive('table'))}
      {tool('Insert table', icon('table_chart'), () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
      {editor.isActive('table') ? <>
        {tool('Add table row', '+ Row', () => editor.chain().focus().addRowAfter().run(), false, tableRows >= 40)}
        {tool('Remove table row', '− Row', () => editor.chain().focus().deleteRow().run(), false, tableRows <= 1)}
        {tool('Add table column', '+ Col', () => editor.chain().focus().addColumnAfter().run(), false, tableColumns >= 8)}
        {tool('Remove table column', '− Col', () => editor.chain().focus().deleteColumn().run(), false, tableColumns <= 1)}
      </> : null}
      {tool('Clear formatting', icon('format_clear'), () => editor.chain().focus().unsetAllMarks().run())}
    </div>
    <div className="dm-wysiwyg-row">
      {tool('Undo', icon('undo'), () => editor.chain().focus().undo().run(), false, !editor.can().undo())}
      {tool('Redo', icon('redo'), () => editor.chain().focus().redo().run(), false, !editor.can().redo())}
      {tool(sourceMode ? 'Apply source' : 'Document source', icon('code'), onSource, sourceMode)}
      {tool(fullScreen ? 'Exit full screen' : 'Full screen', icon(fullScreen ? 'close_fullscreen' : 'open_in_full'), onFullScreen, fullScreen)}
      {tool('Print document', icon('print'), onPrint)}
    </div>
  </div>;
};

const RichDocumentEditor = ({ value, format = 'rich_text_v2', onChange, label }: {
  value: string; format?: string; onChange: (value: string) => void; label: string;
}) => {
  const [fullScreen, setFullScreen] = useState(false);
  const [sourceMode, setSourceMode] = useState(false);
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef('');
  const editor = useEditor({ extensions, content: toWysiwygBody(value, format), immediatelyRender: false,
    onUpdate: ({ editor: current }) => { const next = serializeWysiwygBody(current.getJSON()); lastEmitted.current = next; onChange(next); },
    editorProps: { attributes: { 'aria-label': label, class: 'dm-wysiwyg-content' } },
  });
  useEffect(() => {
    if (!editor) return;
    if (value === lastEmitted.current) return;
    const next = toWysiwygBody(value, format);
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(next)) editor.commands.setContent(next, { emitUpdate: false });
  }, [editor, format, value]);
  if (!editor) return <div className="dm-wysiwyg-loading">Opening document editor…</div>;
  const insertImage = (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1_200_000) { setError('Choose a PNG, JPEG, or WebP image under 1.2 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === 'string') { editor.chain().focus().setImage({ src: reader.result, alt: file.name }).run(); setError(''); } };
    reader.onerror = () => setError('The image could not be read. Try another file.');
    reader.readAsDataURL(file);
  };
  const toggleSource = () => { if (sourceMode) {
    try { const parsed: JSONContent = JSON.parse(source); if (parsed.type !== 'doc' || !Array.isArray(parsed.content) || !safeSource(parsed)) throw new Error(); editor.commands.setContent(parsed); setSourceMode(false); setError(''); }
    catch { setError('Check the document source before applying it.'); }
  } else { setSource(JSON.stringify(editor.getJSON(), null, 2)); setSourceMode(true); } };
  const print = () => {
    const clear = () => document.documentElement.classList.remove('dm-document-printing');
    document.documentElement.classList.add('dm-document-printing');
    window.addEventListener('afterprint', clear, { once: true });
    try { window.print(); } catch { clear(); }
  };
  return <div className={`dm-wysiwyg ${fullScreen ? 'dm-wysiwyg-fullscreen' : ''}`} role="group" aria-label={label}>
    <Toolbar editor={editor} onImage={() => fileRef.current?.click()} onSource={toggleSource} sourceMode={sourceMode} onPrint={print} fullScreen={fullScreen} onFullScreen={() => setFullScreen(current => !current)} onError={setError} />
    <input ref={fileRef} className="sr-only" tabIndex={-1} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { insertImage(event.target.files?.[0]); event.target.value = ''; }} />
    {error ? <p role="alert" className="dm-wysiwyg-error">{error}</p> : null}
    {sourceMode ? <><p className="dm-wysiwyg-source-hint">Apply the edited source before saving your document.</p><textarea className="dm-wysiwyg-source" aria-label="Document source" value={source} onChange={event => setSource(event.target.value)} /></> : <div className="dm-editor-page"><EditorContent editor={editor} /></div>}
  </div>;
};

export default RichDocumentEditor;
