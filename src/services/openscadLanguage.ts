import {
  IndentContext,
  LanguageSupport,
  StreamLanguage,
  StringStream,
  foldService,
  matchBrackets,
  syntaxTree
} from '@codemirror/language';
import { tags } from '@lezer/highlight';

interface OpenScadIndentFrame {
  kind: '{' | '(' | '[' | 'stmt' | 'expr';
  baseIndent: number;
  isClause?: boolean;
  isIfClause?: boolean;
}

interface OpenScadState {
  frames: OpenScadIndentFrame[];
  lineIndent: number;
  linePushedStmt: boolean;
  pendingClauseKeyword: boolean;
  pendingIfKeyword: boolean;
  expectIncludePath: boolean;
  inBlockComment: boolean;
  blockCommentIndent: number;
  inString: boolean;
}

const OPENSCAD_CLAUSE_KEYWORDS = new Set(['for', 'intersection_for', 'if', 'let']);
const OPENSCAD_KEYWORDS = new Set(['module', 'function', 'each', 'assert', 'echo']);
const OPENSCAD_BOOLS = new Set(['true', 'false']);
const OPENSCAD_ATOMS = new Set(['undef', 'PI']);

const openScadTokenTable = {
  keyword: tags.keyword,
  bool: tags.bool,
  atom: tags.atom,
  number: tags.number,
  string: tags.string,
  comment: tags.comment,
  modifier: tags.modifier,
  operator: tags.operator,
  specialVar: tags.special(tags.variableName),
  fnName: tags.function(tags.variableName),
  variableName: tags.variableName,
  bracket: tags.bracket,
  punctuation: tags.punctuation
};

function popTrailingSoft(frames: OpenScadIndentFrame[]): void {
  while (frames.length > 0) {
    const top = frames[frames.length - 1];
    if (top.kind !== 'stmt' && top.kind !== 'expr') break;
    frames.pop();
  }
}

function popMatching(
  frames: OpenScadIndentFrame[],
  openKind: '{' | '(' | '['
): OpenScadIndentFrame | undefined {
  for (let i = frames.length - 1; i >= 0; i--) {
    if (frames[i].kind === openKind) {
      const removed = frames.splice(i);
      return removed[0];
    }
  }
  return undefined;
}

function consumeStringContent(stream: StringStream, state: OpenScadState): void {
  while (!stream.eol()) {
    const ch = stream.next();
    if (ch === '\\') {
      stream.next();
    } else if (ch === '"') {
      state.inString = false;
      return;
    }
  }
  state.inString = true;
}

function consumeBlockCommentContent(stream: StringStream, state: OpenScadState): void {
  while (!stream.eol()) {
    if (stream.match('*/')) {
      state.inBlockComment = false;
      return;
    }
    stream.next();
  }
  state.inBlockComment = true;
}

const openScadLanguage = StreamLanguage.define<OpenScadState>({
  name: 'openscad',
  tokenTable: openScadTokenTable,

  startState(): OpenScadState {
    return {
      frames: [],
      lineIndent: 0,
      linePushedStmt: false,
      pendingClauseKeyword: false,
      pendingIfKeyword: false,
      expectIncludePath: false,
      inBlockComment: false,
      blockCommentIndent: 0,
      inString: false
    };
  },

  copyState(state: OpenScadState): OpenScadState {
    return {
      frames: state.frames.map((frame) => ({ ...frame })),
      lineIndent: state.lineIndent,
      linePushedStmt: state.linePushedStmt,
      pendingClauseKeyword: state.pendingClauseKeyword,
      pendingIfKeyword: state.pendingIfKeyword,
      expectIncludePath: state.expectIncludePath,
      inBlockComment: state.inBlockComment,
      blockCommentIndent: state.blockCommentIndent,
      inString: state.inString
    };
  },

  blankLine(state: OpenScadState): void {
    state.expectIncludePath = false;
    state.linePushedStmt = false;
  },

  token(stream: StringStream, state: OpenScadState): string | null {
    if (stream.sol()) {
      state.lineIndent = stream.indentation();
      state.linePushedStmt = false;
      state.expectIncludePath = false;
    }

    if (state.inBlockComment) {
      consumeBlockCommentContent(stream, state);
      return 'comment';
    }

    if (state.inString) {
      consumeStringContent(stream, state);
      return 'string';
    }

    if (stream.eatSpace()) {
      return null;
    }

    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }

    if (stream.match('/*')) {
      state.blockCommentIndent = state.lineIndent;
      consumeBlockCommentContent(stream, state);
      return 'comment';
    }

    if (stream.peek() === '"') {
      stream.next();
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      consumeStringContent(stream, state);
      return 'string';
    }

    if (state.expectIncludePath && stream.peek() === '<') {
      stream.match(/^<[^>]*>?/);
      state.expectIncludePath = false;
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'string';
    }

    const ch = stream.peek();
    if (ch === '{' || ch === '}' || ch === '(' || ch === ')' || ch === '[' || ch === ']') {
      stream.next();
      if (ch === '{') {
        popTrailingSoft(state.frames);
        state.frames.push({ kind: '{', baseIndent: state.lineIndent });
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        state.linePushedStmt = false;
      } else if (ch === '}') {
        popMatching(state.frames, '{');
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        state.linePushedStmt = false;
      } else if (ch === '(') {
        state.frames.push({
          kind: '(',
          baseIndent: state.lineIndent,
          isClause: state.pendingClauseKeyword,
          isIfClause: state.pendingIfKeyword
        });
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
      } else if (ch === ')') {
        const popped = popMatching(state.frames, '(');
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        const top = state.frames[state.frames.length - 1];
        if (!top || top.kind === '{' || top.kind === 'stmt') {
          if (!state.linePushedStmt) {
            state.frames.push({
              kind: 'stmt',
              baseIndent: state.lineIndent,
              isIfClause: popped?.isIfClause
            });
            state.linePushedStmt = true;
          } else if (popped?.isIfClause && top?.kind === 'stmt') {
            top.isIfClause = true;
          }
        } else if (top.kind === '[' && popped?.isClause) {
          if (!state.linePushedStmt) {
            state.frames.push({
              kind: 'stmt',
              baseIndent: state.lineIndent,
              isIfClause: popped?.isIfClause
            });
            state.linePushedStmt = true;
          }
        }
      } else if (ch === '[') {
        state.frames.push({ kind: '[', baseIndent: state.lineIndent });
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
      } else {
        popMatching(state.frames, '[');
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
      }
      return 'bracket';
    }

    if (ch === ';') {
      stream.next();
      popTrailingSoft(state.frames);
      state.linePushedStmt = false;
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'punctuation';
    }

    if (ch === ',') {
      stream.next();
      let idx = state.frames.length - 1;
      if (idx >= 0 && state.frames[idx].kind === 'stmt') {
        while (idx >= 0 && state.frames[idx].kind === 'stmt') {
          idx--;
        }
        if (idx >= 0 && state.frames[idx].kind === '[') {
          state.frames.splice(idx + 1);
        }
      }
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'punctuation';
    }

    if (ch === '#') {
      stream.next();
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'modifier';
    }

    if (stream.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/)) {
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'number';
    }

    if (stream.match(/^\$[A-Za-z0-9_]+/)) {
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'specialVar';
    }

    const identMatch = stream.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identMatch) {
      const word = typeof identMatch === 'boolean' ? stream.current() : identMatch[0];
      if (word === 'include' || word === 'use') {
        state.expectIncludePath = true;
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        return 'keyword';
      }
      if (OPENSCAD_CLAUSE_KEYWORDS.has(word)) {
        state.pendingClauseKeyword = true;
        state.pendingIfKeyword = word === 'if';
        return 'keyword';
      }
      if (word === 'else') {
        for (let i = state.frames.length - 1; i >= 0; i--) {
          if (state.frames[i].kind !== 'stmt') break;
          if (state.frames[i].isIfClause) {
            state.frames.splice(i);
            break;
          }
        }
        const top = state.frames[state.frames.length - 1];
        if (!top || top.kind === '{' || top.kind === '[' || top.kind === 'stmt') {
          state.frames.push({ kind: 'stmt', baseIndent: state.lineIndent });
          state.linePushedStmt = true;
        }
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        return 'keyword';
      }
      if (OPENSCAD_KEYWORDS.has(word)) {
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        return 'keyword';
      }
      if (OPENSCAD_BOOLS.has(word)) {
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        return 'bool';
      }
      if (OPENSCAD_ATOMS.has(word)) {
        state.pendingClauseKeyword = false;
        state.pendingIfKeyword = false;
        return 'atom';
      }
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return stream.match(/^\s*\(/, false) ? 'fnName' : 'variableName';
    }

    if (stream.match(/^(?:==|!=|<=|>=|&&|\|\|)/)) {
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'operator';
    }

    if (ch === '=') {
      stream.next();
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      const top = state.frames[state.frames.length - 1];
      if (!top || top.kind === '{' || top.kind === 'stmt') {
        while (
          state.frames.length > 0 &&
          state.frames[state.frames.length - 1].kind === 'stmt'
        ) {
          state.frames.pop();
        }
        state.frames.push({ kind: 'expr', baseIndent: state.lineIndent });
        state.linePushedStmt = false;
      }
      return 'operator';
    }

    if (stream.match(/^[+\-*/%^!<>?:]/)) {
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'operator';
    }

    if (ch === '.') {
      stream.next();
      state.pendingClauseKeyword = false;
      state.pendingIfKeyword = false;
      return 'punctuation';
    }

    stream.next();
    state.pendingClauseKeyword = false;
    state.pendingIfKeyword = false;
    return null;
  },

  indent(state: OpenScadState, textAfter: string, cx: IndentContext): number | null {
    if (state.inString) return null;
    if (state.inBlockComment) {
      return textAfter.startsWith('*') ? state.blockCommentIndent + 1 : null;
    }

    const first = textAfter[0];
    if (first === '}' || first === ')' || first === ']') {
      const openKind: '{' | '(' | '[' = first === '}' ? '{' : first === ')' ? '(' : '[';
      for (let i = state.frames.length - 1; i >= 0; i--) {
        if (state.frames[i].kind === openKind) {
          return state.frames[i].baseIndent;
        }
      }
      return 0;
    }

    const top = state.frames[state.frames.length - 1];
    if (/^else(?:\b|$)/.test(textAfter)) {
      for (let i = state.frames.length - 1; i >= 0; i--) {
        if (state.frames[i].kind !== 'stmt') break;
        if (state.frames[i].isIfClause) {
          return state.frames[i].baseIndent;
        }
      }
    }
    if (first === '{' && top && (top.kind === 'stmt' || top.kind === 'expr')) {
      return top.baseIndent;
    }

    return top ? top.baseIndent + cx.unit : 0;
  },

  languageData: {
    name: 'openscad',
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
    indentOnInput: /^\s*(?:[}\])\{]|\*\/|else)$/,
    closeBrackets: { brackets: ['(', '[', '{', '"'] }
  }
});

const FOLD_SCAN_LIMIT = 50000;

const openScadFoldService = foldService.of((state, lineStart, lineEnd) => {
  const tree = syntaxTree(state);
  const lineText = state.doc.sliceString(lineStart, lineEnd);

  // Track unmatched opening brackets on this line (skipping strings/comments)
  const openStack: Array<{ ch: string; pos: number }> = [];
  for (let i = 0; i < lineText.length; i++) {
    const ch = lineText[i];
    if (ch !== '{' && ch !== '[' && ch !== '(' && ch !== '}' && ch !== ']' && ch !== ')') {
      continue;
    }
    const pos = lineStart + i;
    if (tree.resolveInner(pos, 1).type.name !== 'bracket') continue;
    if (ch === '{' || ch === '[' || ch === '(') {
      openStack.push({ ch, pos });
    } else {
      const expectedOpen = ch === '}' ? '{' : ch === ']' ? '[' : '(';
      for (let j = openStack.length - 1; j >= 0; j--) {
        if (openStack[j].ch === expectedOpen) {
          openStack.splice(j);
          break;
        }
      }
    }
  }

  const lastOpen = openStack[openStack.length - 1];
  if (lastOpen) {
    const match = matchBrackets(state, lastOpen.pos, 1, { maxScanDistance: FOLD_SCAN_LIMIT });
    if (match?.matched && match.end && match.end.from > lineEnd) {
      return { from: lastOpen.pos + 1, to: match.end.from };
    }
  }

  // Fallback: fold multi-line /* ... */ block comments starting on this line
  let searchFrom = 0;
  while (searchFrom < lineText.length) {
    const relIdx = lineText.indexOf('/*', searchFrom);
    if (relIdx < 0) break;
    const absIdx = lineStart + relIdx;
    if (tree.resolveInner(absIdx, 1).type.name === 'comment') {
      const scanEnd = Math.min(state.doc.length, absIdx + 2 + FOLD_SCAN_LIMIT);
      const rest = state.doc.sliceString(absIdx + 2, scanEnd);
      const closeRel = rest.indexOf('*/');
      if (closeRel >= 0) {
        const closeAbs = absIdx + 2 + closeRel;
        if (closeAbs > lineEnd) {
          return { from: absIdx + 2, to: closeAbs };
        }
      }
    }
    searchFrom = relIdx + 2;
  }

  return null;
});

/**
 * CodeMirror 6 language support for OpenSCAD with accurate bracket matching,
 * auto-indentation, and code folding.
 */
export function openscad(): LanguageSupport {
  return new LanguageSupport(openScadLanguage, [openScadFoldService]);
}
