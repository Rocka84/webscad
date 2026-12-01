import React, { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { oneDark } from '@codemirror/theme-one-dark';
import { MobileKeyboardToolbar } from './MobileKeyboardToolbar';

interface CodeEditorProps {
  code: string;
  onChange: (value: string) => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({ code, onChange }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const isExternalSyncRef = useRef(false);

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;

    const startState = EditorState.create({
      doc: code.replace(/\r\n/g, '\n'),
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        indentOnInput(),
        foldGutter(),
        cpp(), // OpenSCAD uses C-like syntax
        oneDark,
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isExternalSyncRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        EditorView.theme({
          '&': {
            height: '100%',
            fontSize: '14px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
          },
          '.cm-scroller': {
            overflow: 'auto'
          },
          '.cm-content': {
            paddingBottom: '32px'
          }
        })
      ]
    });

    const view = new EditorView({
      state: startState,
      parent: containerEl
    });
    viewRef.current = view;

    let prevHeight = containerEl.getBoundingClientRect().height;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const nextHeight =
              entries[0]?.contentRect.height ?? containerEl.getBoundingClientRect().height;
            if (nextHeight > 0 && prevHeight > 0 && nextHeight < prevHeight && view.hasFocus) {
              view.dispatch({
                effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'nearest' })
              });
            }
            if (nextHeight > 0) {
              prevHeight = nextHeight;
            }
          })
        : null;
    resizeObserver?.observe(containerEl);

    return () => {
      resizeObserver?.disconnect();
      view.destroy();
    };
  }, []);

  // Update editor if external code changes (e.g., project load or file switch)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    const normalizedIncoming = code.replace(/\r\n/g, '\n');
    if (normalizedIncoming !== currentDoc) {
      isExternalSyncRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: normalizedIncoming }
        });
      } finally {
        isExternalSyncRef.current = false;
      }
    }
  }, [code]);

  // Insert snippet at current cursor or selection
  const handleInsert = (snippet: string) => {
    const view = viewRef.current;
    if (!view) return;

    const { state, dispatch } = view;
    const selection = state.selection.main;
    dispatch({
      changes: { from: selection.from, to: selection.to, insert: snippet },
      selection: { anchor: selection.from + snippet.length }
    });
    view.focus();
  };

  const handleUndo = () => {
    if (viewRef.current) undo(viewRef.current);
  };

  const handleRedo = () => {
    if (viewRef.current) redo(viewRef.current);
  };

  const handleTab = () => {
    handleInsert('  ');
  };

  return (
    <div className="flex flex-col h-full bg-[#282c34] overflow-hidden">
      <div ref={containerRef} className="flex-1 overflow-hidden" />
      <MobileKeyboardToolbar
        onInsert={handleInsert}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onTab={handleTab}
      />
    </div>
  );
};
