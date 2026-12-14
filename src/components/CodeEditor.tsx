import React, { useEffect, useRef, useState } from 'react';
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
  currentCompletions,
  closeBrackets,
  closeBracketsKeymap,
  startCompletion
} from '@codemirror/autocomplete';
import {
  search,
  getSearchQuery,
  setSearchQuery,
  searchPanelOpen,
  openSearchPanel,
  closeSearchPanel,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  highlightSelectionMatches,
  selectNextOccurrence
} from '@codemirror/search';
import { openscad } from '../services/openscadLanguage';
import { oneDark } from '@codemirror/theme-one-dark';
import { MobileKeyboardToolbar } from './MobileKeyboardToolbar';
import { EditorSearchBar } from './EditorSearchBar';
import { useI18n } from '../i18n/useI18n';
import { ProjectFileContent } from '../services/projectUtils';
import {
  OpenScadWorkspaceContext,
  createOpenScadCompletionSource,
  createOpenScadHoverTooltipExtension,
  createOpenScadSignatureTooltipExtension,
  dismissSignatureTooltip,
  triggerSignatureTooltip
} from '../services/openscadCompletions';
import {
  EMPTY_SEARCH_STATS,
  INITIAL_SEARCH_OPTIONS,
  SearchMatchStats,
  SearchOptionsState,
  computeSearchMatchStats,
  createEditorSearchQuery,
  findNearestMatchRange
} from '../services/editorSearchUtils';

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

function normalizeForEditor(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

function restoreFileFormat(docText: string, hasBom: boolean, hasCrlf: boolean): string {
  const normalized = hasCrlf ? docText.replace(/\n/g, '\r\n') : docText;
  return hasBom ? `\uFEFF${normalized}` : normalized;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  code,
  onChange,
  activeFilePath,
  projectFiles,
  installedLibraries
}) => {
  const { locale } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const workspaceContextRef = useRef<OpenScadWorkspaceContext>({
    activeFilePath,
    projectFiles,
    installedLibraries,
    locale
  });
  workspaceContextRef.current = { activeFilePath, projectFiles, installedLibraries, locale };
  const isExternalSyncRef = useRef(false);
  const hasBomRef = useRef(code.startsWith('\uFEFF'));
  const hasCrlfRef = useRef(code.includes('\r\n'));
  const lastEmittedCodeRef = useRef<string | null>(code);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [searchOptions, setSearchOptions] = useState<SearchOptionsState>(INITIAL_SEARCH_OPTIONS);
  const [searchStats, setSearchStats] = useState<SearchMatchStats>(EMPTY_SEARCH_STATS);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isSearchOpenRef = useRef(isSearchOpen);
  isSearchOpenRef.current = isSearchOpen;
  const searchOptionsRef = useRef(searchOptions);
  searchOptionsRef.current = searchOptions;

  const syncViewSearchQuery = (view: EditorView, opts: SearchOptionsState) => {
    if (!searchPanelOpen(view.state)) {
      openSearchPanel(view);
    }
    const query = createEditorSearchQuery(opts);
    if (!getSearchQuery(view.state).eq(query)) {
      view.dispatch({ effects: setSearchQuery.of(query) });
    }
    return query;
  };

  const openSearchUi = (withReplace: boolean) => {
    const view = viewRef.current;
    if (!view) return;

    const sel = view.state.selection.main;
    let nextOpts = searchOptionsRef.current;
    if (!sel.empty) {
      const selectedText = view.state.doc.sliceString(sel.from, sel.to);
      if (selectedText.length > 0 && selectedText.length <= 120 && !/[\r\n]/.test(selectedText)) {
        nextOpts = { ...nextOpts, search: selectedText };
      }
    }

    searchOptionsRef.current = nextOpts;
    isSearchOpenRef.current = true;
    setSearchOptions(nextOpts);
    setIsSearchOpen(true);
    if (withReplace) {
      setShowReplace(true);
    }

    const query = syncViewSearchQuery(view, nextOpts);
    setSearchStats(computeSearchMatchStats(view.state, query));

    const targetRef = withReplace && nextOpts.search ? replaceInputRef : searchInputRef;
    requestAnimationFrame(() => {
      targetRef.current?.focus();
      targetRef.current?.select();
    });
  };

  const closeSearchUi = () => {
    const view = viewRef.current;
    isSearchOpenRef.current = false;
    setIsSearchOpen(false);
    if (view) {
      closeSearchPanel(view);
      view.focus();
    }
  };

  const openSearchUiRef = useRef(openSearchUi);
  openSearchUiRef.current = openSearchUi;
  const closeSearchUiRef = useRef(closeSearchUi);
  closeSearchUiRef.current = closeSearchUi;

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;

    const getContext = () => workspaceContextRef.current;
    const completionSource = createOpenScadCompletionSource(getContext);

    const startState = EditorState.create({
      doc: normalizeForEditor(code),
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching({ maxScanDistance: 50000 }),
        closeBrackets(),
        indentOnInput(),
        foldGutter(),
        openscad(),
        oneDark,
        search({
          createPanel: () => {
            const dom = document.createElement('div');
            dom.style.display = 'none';
            return { dom };
          }
        }),
        highlightSelectionMatches(),
        tooltips({
          position: 'fixed',
          tooltipSpace: getVisualViewportTooltipSpace
        }),
        autocompletion({
          override: [completionSource],
          activateOnTyping: true,
          activateOnTypingDelay: 220,
          maxRenderedOptions: 40,
          closeOnBlur: true,
          icons: true,
          tooltipClass: () => 'cm-scad-autocomplete'
        }),
        createOpenScadSignatureTooltipExtension(getContext),
        createOpenScadHoverTooltipExtension(getContext),
        Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
        keymap.of([
          {
            key: 'Mod-f',
            run: () => {
              openSearchUiRef.current(false);
              return true;
            },
            preventDefault: true
          },
          {
            key: 'Mod-h',
            run: () => {
              openSearchUiRef.current(true);
              return true;
            },
            preventDefault: true
          },
          {
            mac: 'Mod-Alt-f',
            run: () => {
              openSearchUiRef.current(true);
              return true;
            },
            preventDefault: true
          },
          { key: 'F3', run: findNext, shift: findPrevious, preventDefault: true },
          { key: 'Mod-g', run: findNext, shift: findPrevious, preventDefault: true },
          { key: 'Mod-d', run: selectNextOccurrence, preventDefault: true },
          {
            key: 'Escape',
            run: (view) => {
              if (currentCompletions(view.state).length > 0) return false;
              if (dismissSignatureTooltip(view)) return true;
              if (!isSearchOpenRef.current) return false;
              closeSearchUiRef.current();
              return true;
            }
          },
          {
            key: 'Mod-Shift-Space',
            run: triggerSignatureTooltip,
            preventDefault: true
          },
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isExternalSyncRef.current) {
            const nextCode = restoreFileFormat(
              update.state.doc.toString(),
              hasBomRef.current,
              hasCrlfRef.current
            );
            lastEmittedCodeRef.current = nextCode;
            onChangeRef.current(nextCode);
          }
          if (isSearchOpenRef.current && (update.docChanged || update.selectionSet)) {
            const query = createEditorSearchQuery(searchOptionsRef.current);
            setSearchStats(computeSearchMatchStats(update.state, query));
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
    if (code !== lastEmittedCodeRef.current) {
      hasBomRef.current = code.startsWith('\uFEFF');
      hasCrlfRef.current = code.includes('\r\n');
      lastEmittedCodeRef.current = code;
    }
    const currentDoc = view.state.doc.toString();
    const normalizedIncoming = normalizeForEditor(code);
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
      selection: { anchor: selection.from + snippet.length },
      userEvent: 'input.type'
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

  const handleSearchOptionsChange = (nextOpts: SearchOptionsState) => {
    const prevOpts = searchOptionsRef.current;
    searchOptionsRef.current = nextOpts;
    setSearchOptions(nextOpts);

    const view = viewRef.current;
    if (!view) return;

    const query = syncViewSearchQuery(view, nextOpts);
    const searchCriteriaChanged =
      nextOpts.search !== prevOpts.search ||
      nextOpts.caseSensitive !== prevOpts.caseSensitive ||
      nextOpts.wholeWord !== prevOpts.wholeWord ||
      nextOpts.regexp !== prevOpts.regexp;

    if (searchCriteriaChanged && nextOpts.search && query.valid) {
      const sel = view.state.selection.main;
      const nearest = findNearestMatchRange(view.state, query, sel.from);
      if (nearest && (nearest.from !== sel.from || nearest.to !== sel.to)) {
        view.dispatch({
          selection: { anchor: nearest.from, head: nearest.to },
          effects: EditorView.scrollIntoView(nearest.from, { y: 'center' }),
          userEvent: 'select.search'
        });
      }
    }

    setSearchStats(computeSearchMatchStats(view.state, query));
  };

  const runSearchCommand = (cmd: (v: EditorView) => boolean) => {
    const view = viewRef.current;
    if (!view) return;
    const query = syncViewSearchQuery(view, searchOptionsRef.current);
    cmd(view);
    setSearchStats(computeSearchMatchStats(view.state, query));
  };

  return (
    <div className="flex flex-col h-full bg-[#282c34] overflow-hidden">
      <EditorSearchBar
        isOpen={isSearchOpen}
        showReplace={showReplace}
        options={searchOptions}
        stats={searchStats}
        searchInputRef={searchInputRef}
        replaceInputRef={replaceInputRef}
        onOptionsChange={handleSearchOptionsChange}
        onToggleReplace={() => setShowReplace((prev) => !prev)}
        onFindNext={() => runSearchCommand(findNext)}
        onFindPrev={() => runSearchCommand(findPrevious)}
        onReplaceNext={() => runSearchCommand(replaceNext)}
        onReplaceAll={() => runSearchCommand(replaceAll)}
        onClose={closeSearchUi}
      />
      <div ref={containerRef} className="flex-1 overflow-hidden" />
      <MobileKeyboardToolbar
        onInsert={handleInsert}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onTab={handleTab}
        onTriggerAutocomplete={handleTriggerAutocomplete}
        onOpenSearch={() => openSearchUi(false)}
      />
    </div>
  );
};
