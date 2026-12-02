import { EditorState } from '@codemirror/state';
import { SearchQuery } from '@codemirror/search';

export interface SearchOptionsState {
  search: string;
  replace: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
}

export interface SearchMatchStats {
  valid: boolean;
  total: number;
  currentIndex: number;
  capped: boolean;
}

export const INITIAL_SEARCH_OPTIONS: SearchOptionsState = {
  search: '',
  replace: '',
  caseSensitive: false,
  wholeWord: false,
  regexp: false
};

export const EMPTY_SEARCH_STATS: SearchMatchStats = {
  valid: true,
  total: 0,
  currentIndex: 0,
  capped: false
};

/**
 * Builds a CodeMirror SearchQuery matching the current search UI options.
 */
export function createEditorSearchQuery(opts: SearchOptionsState): SearchQuery {
  return new SearchQuery({
    search: opts.search,
    replace: opts.replace,
    caseSensitive: opts.caseSensitive,
    wholeWord: opts.wholeWord,
    regexp: opts.regexp,
    literal: !opts.regexp
  });
}

/**
 * Counts document matches and finds the 1-based index of the currently selected match.
 */
export function computeSearchMatchStats(
  state: EditorState,
  query: SearchQuery,
  maxCount = 999
): SearchMatchStats {
  if (!query.search) {
    return { valid: true, total: 0, currentIndex: 0, capped: false };
  }
  if (!query.valid) {
    return { valid: false, total: 0, currentIndex: 0, capped: false };
  }

  const cursor = query.getCursor(state);
  const sel = state.selection.main;
  let total = 0;
  let currentIndex = 0;
  let capped = false;

  while (true) {
    const next = cursor.next();
    if (next.done) break;
    const { from, to } = next.value;
    total++;
    if (currentIndex === 0 && from === sel.from && to === sel.to) {
      currentIndex = total;
    }
    if (total > maxCount) {
      total = maxCount;
      capped = true;
      break;
    }
  }

  return { valid: true, total, currentIndex, capped };
}

/**
 * Returns the nearest match range at/after `fromPos`, wrapping around to the start of the document.
 */
export function findNearestMatchRange(
  state: EditorState,
  query: SearchQuery,
  fromPos: number
): { from: number; to: number } | null {
  if (!query.search || !query.valid) return null;

  const clampedFrom = Math.max(0, Math.min(fromPos, state.doc.length));
  const ahead = query.getCursor(state, clampedFrom).next();
  if (!ahead.done) {
    return { from: ahead.value.from, to: ahead.value.to };
  }

  if (clampedFrom > 0) {
    const wrapped = query.getCursor(state, 0).next();
    if (!wrapped.done) {
      return { from: wrapped.value.from, to: wrapped.value.to };
    }
  }

  return null;
}
