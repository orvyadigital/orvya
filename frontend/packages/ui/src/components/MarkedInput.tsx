import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { EditorContent, Extension, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Fragment, Slice, type Node as Doc } from '@tiptap/pm/model';
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** Trecho do texto (posições de caractere, como num `textarea`) e as classes com que ele aparece. */
export interface TextMark {
  from: number;
  to: number;
  className: string;
}

/** O mesmo que se lê e se faz num `textarea`, com as posições contadas no texto. */
export interface MarkedInputHandle {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  focus: () => void;
  setSelectionRange: (start: number, end?: number) => void;
  /** Troca o trecho e põe o cursor no fim dele, ou seleciona `select`. O Ctrl+Z desfaz. */
  replaceRange: (start: number, end: number, insert: string, select?: [number, number]) => void;
  /** Lugar da seleção na tela. */
  selectionRect: () => DOMRect | null;
}

export interface MarkedInputProps {
  ref?: Ref<MarkedInputHandle>;
  value: string;
  onChange: (value: string, selection: { start: number; end: number }) => void;
  onSelect?: (selection: { start: number; end: number }) => void;
  /** `true`: a tecla já foi usada. */
  onKeyDown?: (event: KeyboardEvent) => boolean;
  /** O texto que entra no lugar do colado, ou `true` quando não há texto a pôr. Sem retorno, entra o texto simples. */
  onPaste?: (data: DataTransfer) => string | true | undefined;
  /** Como o texto aparece. O valor não muda. Precisa ser a mesma função em todos os desenhos. */
  marks: (text: string) => TextMark[];
  ariaLabel: string;
  placeholder?: string;
  /** Atributos que mudam com a tela (lista aberta, erro). */
  aria?: Record<`aria-${string}`, string | undefined>;
}

// Cada linha é um parágrafo: a posição no documento é a do texto mais a abertura do parágrafo e as duas bordas dos anteriores.
const textOf = (doc: Doc) => {
  const lines: string[] = [];
  doc.forEach((line) => lines.push(line.textContent));
  return lines.join('\n');
};
const toPos = (doc: Doc, offset: number) => {
  let rest = Math.max(0, offset);
  let start = 0;
  for (let n = 0; ; n++) {
    const size = doc.child(n).content.size;
    if (rest <= size || n === doc.childCount - 1) return start + 1 + Math.min(rest, size);
    rest -= size + 1;
    start += size + 2;
  }
};
const toOffset = (doc: Doc, pos: number) => Math.max(0, pos - 1 - doc.resolve(pos).index(0));
const selectionOf = (state: EditorState) => ({
  start: toOffset(state.doc, state.selection.from),
  end: toOffset(state.doc, state.selection.to),
});
const contentOf = (text: string) => ({
  type: 'doc',
  content: text.split('\n').map((line) => ({
    type: 'paragraph',
    content: line ? [{ type: 'text', text: line }] : [],
  })),
});

const marksExtension = (marks: (text: string) => TextMark[]) => {
  const draw = (doc: Doc) =>
    DecorationSet.create(
      doc,
      marks(textOf(doc)).map((m) =>
        Decoration.inline(toPos(doc, m.from), toPos(doc, m.to), { class: m.className }),
      ),
    );
  return Extension.create({
    name: 'textMarks',
    addProseMirrorPlugins: () => {
      const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
        state: {
          init: (_, state) => draw(state.doc),
          apply: (tr, now) => (tr.docChanged ? draw(tr.doc) : now),
        },
        props: { decorations: (state) => plugin.getState(state) },
      });
      return [plugin];
    },
  });
};

/**
 * Campo de texto simples que mostra a formatação enquanto a pessoa digita (a do WhatsApp, por exemplo): o valor continua
 * sendo o texto, com os sinais, e só a aparência muda. Quem usa trata o Enter; sem isso, ele quebra a linha.
 */
export function MarkedInput({
  ref,
  value,
  marks,
  ariaLabel,
  placeholder = '',
  aria,
  ...events
}: MarkedInputProps) {
  const latest = useRef(events);
  latest.current = events;
  /** Antes do primeiro foco, o cursor conta como no fim do rascunho; o editor o deixaria no começo. */
  const visited = useRef(false);
  const replace = useRef<(text: string) => void>(() => {});
  // Fixos: opções novas a cada desenho fariam o editor se reconfigurar a cada tecla.
  const [options] = useState(() => ({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        code: false,
        codeBlock: false,
        bold: false,
        italic: false,
        strike: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        horizontalRule: false,
        hardBreak: false,
        trailingNode: false,
        link: false,
        underline: false,
      }),
      Placeholder.configure({ placeholder }),
      marksExtension(marks),
    ],
    content: contentOf(value),
    // Copiar do campo: uma quebra por linha, e não duas.
    coreExtensionOptions: { clipboardTextSerializer: { blockSeparator: '\n' } },
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': ariaLabel,
        'aria-multiline': 'true',
        ...(placeholder ? { 'aria-placeholder': placeholder } : {}),
        'data-slot': 'input-group-control',
      },
      handleKeyDown: (_view: unknown, event: KeyboardEvent) => latest.current.onKeyDown?.(event) ?? false,
      handlePaste: (_view: unknown, event: ClipboardEvent) => {
        const data = event.clipboardData;
        if (!data) return false;
        event.preventDefault();
        const used = latest.current.onPaste?.(data);
        if (used !== true) replace.current(used ?? data.getData('text/plain'));
        return true;
      },
    },
  }));
  const editor = useEditor({
    ...options,
    onFocus: () => {
      visited.current = true;
    },
    onSelectionUpdate: ({ editor: e }) => latest.current.onSelect?.(selectionOf(e.state)),
    onUpdate: ({ editor: e }) => latest.current.onChange(textOf(e.state.doc), selectionOf(e.state)),
  });

  const replaceRange: MarkedInputHandle['replaceRange'] = (start, end, insert, select) => {
    const { state, view } = editor;
    visited.current = true;
    const text = insert.replace(/\r\n?/g, '\n');
    const from = toPos(state.doc, start);
    const to = toPos(state.doc, end);
    const { schema, tr } = state;
    if (text) {
      const lines = text
        .split('\n')
        .map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line) : null));
      tr.replace(from, to, new Slice(Fragment.from(lines), 1, 1));
    } else tr.delete(from, to);
    const [a, b] = select ?? [start + text.length, start + text.length];
    view.dispatch(
      tr.setSelection(TextSelection.create(tr.doc, toPos(tr.doc, a), toPos(tr.doc, b))).scrollIntoView(),
    );
  };
  replace.current = (text) => {
    const { start, end } = selectionOf(editor.state);
    if (text) replaceRange(start, end, text);
  };

  useImperativeHandle(ref, () => {
    const setSelectionRange = (start: number, end = start) => {
      visited.current = true;
      const { doc, tr } = editor.state;
      editor.view.dispatch(tr.setSelection(TextSelection.create(doc, toPos(doc, start), toPos(doc, end))));
    };
    return {
      get value() {
        return textOf(editor.state.doc);
      },
      get selectionStart() {
        return visited.current ? selectionOf(editor.state).start : textOf(editor.state.doc).length;
      },
      get selectionEnd() {
        return visited.current ? selectionOf(editor.state).end : textOf(editor.state.doc).length;
      },
      focus: () => {
        if (!visited.current) setSelectionRange(textOf(editor.state.doc).length);
        editor.view.focus();
      },
      setSelectionRange,
      replaceRange,
      selectionRect: () => {
        const selection = editor.view.dom.ownerDocument.getSelection();
        return selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    if (editor.isDestroyed || value === textOf(editor.state.doc)) return;
    editor.commands.setContent(contentOf(value), { emitUpdate: false });
  }, [editor, value]);

  const ariaKey = JSON.stringify(aria ?? {});
  useEffect(() => {
    if (editor.isDestroyed) return;
    const dom = editor.view.dom;
    const names = Object.entries(aria ?? {});
    for (const [name, set] of names)
      if (set === undefined) dom.removeAttribute(name);
      else dom.setAttribute(name, set);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, ariaKey]);

  return <EditorContent editor={editor} data-slot="marked-input" className="min-w-0" />;
}
