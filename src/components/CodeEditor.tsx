import React, { useEffect, useRef } from 'react';
import { EditorState, Prec } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightActiveLine,
  tooltips
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import {
  autocompletion,
  acceptCompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
  startCompletion
} from '@codemirror/autocomplete';
import { cpp } from '@codemirror/lang-cpp';
import { oneDark } from '@codemirror/theme-one-dark';
import { MobileKeyboardToolbar } from './MobileKeyboardToolbar';
import { ProjectFileContent } from '../services/projectUtils';
import {
  OpenScadWorkspaceContext,
  createOpenScadCompletionSource,
  createOpenScadHoverTooltipExtension,
  createOpenScadSignatureTooltipExtension
} from '../services/openscadCompletions';

interface CodeEditorProps {
  code: string;
  onChange: (value: string) => void;
  activeFilePath?: string;
  projectFiles?: Record<string, ProjectFileContent>;
  installedLibraries?: Record<string, string>;
}

function getVisualViewportTooltipSpace(): { left: number; top: number; right: number; bottom: number } {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (vv) {
    return {
      left: vv.offsetLeft,
      top: vv.offsetTop,
      right: vv.offsetLeft + vv.width,
      bottom: vv.offsetTop + vv.height
    };
  }
  return {
    left: 0,
    top: 0,
    right: typeof window !== 'undefined' ? window.innerWidth : 1024,
    bottom: typeof window !== 'undefined' ? window.innerHeight : 768
  };
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  code,
  onChange,
  activeFilePath,
  projectFiles,
  installedLibraries
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const workspaceContextRef = useRef<OpenScadWorkspaceContext>({
    activeFilePath,
    projectFiles,
    installedLibraries
  });
  workspaceContextRef.current = { activeFilePath, projectFiles, installedLibraries };
  const isExternalSyncRef = useRef(false);

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;

    const getContext = () => workspaceContextRef.current;
    const completionSource = createOpenScadCompletionSource(getContext);

    const startState = EditorState.create({
      doc: code.replace(/\r\n/g, '\n'),
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        closeBrackets(),
        indentOnInput(),
        foldGutter(),
        cpp(), // OpenSCAD uses C-like syntax
        oneDark,
        tooltips({
          position: 'fixed',
          tooltipSpace: getVisualViewportTooltipSpace
        }),
        autocompletion({
          override: [completionSource],
          activateOnTyping: true,
          activateOnTypingDelay: 80,
          maxRenderedOptions: 40,
          closeOnBlur: true,
          icons: true,
          tooltipClass: () => 'cm-scad-autocomplete'
        }),
        createOpenScadSignatureTooltipExtension(getContext),
        createOpenScadHoverTooltipExtension(getContext),
        Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isExternalSyncRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        EditorView.theme({
          '&.cm-editor': {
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

  const handleTriggerAutocomplete = () => {
    const view = viewRef.current;
    if (!view) return;
    view.focus();
    startCompletion(view);
  };

  return (
    <div className="flex flex-col h-full bg-[#282c34] overflow-hidden">
      <div ref={containerRef} className="flex-1 overflow-hidden" />
      <MobileKeyboardToolbar
        onInsert={handleInsert}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onTab={handleTab}
        onTriggerAutocomplete={handleTriggerAutocomplete}
      />
    </div>
  );
};
