// Pure parser for OpenSCAD `-o .csg` output to extract `#` (highlight) and `%` (background) geometry

export type CsgModifier = '#' | '%';

export interface CsgNode {
  modifier: CsgModifier | null;
  name: string;
  header: string;
  isBlock: boolean;
  children: CsgNode[];
}

export interface ExtractedDebugScad {
  hasHighlight: boolean;
  hasBackground: boolean;
  highlightScad: string;
  backgroundScad: string;
}

const SPATIAL_WRAPPERS = new Set([
  'multmatrix',
  'resize',
  'linear_extrude',
  'rotate_extrude',
  'scale',
  'translate',
  'rotate',
  'mirror',
  'offset'
]);

function skipTrivia(src: string, idx: number): number {
  const len = src.length;
  let i = idx;
  while (i < len) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      if (i < len) i += 2;
      continue;
    }
    break;
  }
  return i;
}

function skipStringLiteral(src: string, idx: number): number {
  // Starts at opening quote '"'
  const len = src.length;
  let i = idx + 1;
  while (i < len) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      return i + 1;
    }
    i++;
  }
  return len;
}

function readBalancedParens(src: string, idx: number): number {
  const len = src.length;
  let depth = 0;
  let i = idx;
  while (i < len) {
    const ch = src[i];
    if (ch === '"') {
      i = skipStringLiteral(src, i);
      continue;
    }
    if (ch === '(') {
      depth++;
      i++;
      continue;
    }
    if (ch === ')') {
      depth--;
      i++;
      if (depth <= 0) return i;
      continue;
    }
    i++;
  }
  return len;
}

function parseStatements(src: string, startIdx: number, stopOnBrace: boolean): {
  nodes: CsgNode[];
  nextIdx: number;
} {
  const len = src.length;
  const nodes: CsgNode[] = [];
  let i = startIdx;

  while (i < len) {
    i = skipTrivia(src, i);
    if (i >= len) break;

    if (stopOnBrace && src[i] === '}') {
      i++;
      break;
    }

    let modifier: CsgModifier | null = null;
    while (i < len && (src[i] === '#' || src[i] === '%' || src[i] === '*' || src[i] === '!')) {
      if (src[i] === '#' || src[i] === '%') {
        modifier = src[i] as CsgModifier;
      }
      i++;
      i = skipTrivia(src, i);
    }

    if (i >= len) break;
    if (stopOnBrace && src[i] === '}') {
      i++;
      break;
    }

    // Parse identifier (may start with $ like n0 or identifier chars)
    const nameStart = i;
    while (i < len && /[A-Za-z0-9_$]/.test(src[i])) {
      i++;
    }
    const name = src.slice(nameStart, i);
    if (!name) {
      // Unexpected token: advance safely to avoid infinite loops
      i++;
      continue;
    }

    i = skipTrivia(src, i);
    if (i < len && src[i] === '(') {
      const parenEnd = readBalancedParens(src, i);
      const args = src.slice(i, parenEnd);
      i = skipTrivia(src, parenEnd);
      const header = `${name}${args}`;

      if (i < len && src[i] === '{') {
        const inner = parseStatements(src, i + 1, true);
        i = inner.nextIdx;
        nodes.push({
          modifier,
          name,
          header,
          isBlock: true,
          children: inner.nodes
        });
      } else {
        if (i < len && src[i] === ';') {
          i++;
        }
        nodes.push({
          modifier,
          name,
          header,
          isBlock: false,
          children: []
        });
      }
    } else {
      // Fallback for malformed tokens
      if (i < len && src[i] === ';') i++;
    }
  }

  return { nodes, nextIdx: i };
}

function serializeCsgNode(
  node: CsgNode,
  isRootTarget: boolean,
  stripModifiersInDescendants: Set<CsgModifier>,
  indentLevel = 0
): string {
  const indent = '\t'.repeat(indentLevel);
  const effectiveModifier = isRootTarget
    ? ''
    : node.modifier && !stripModifiersInDescendants.has(node.modifier)
    ? node.modifier
    : '';

  if (!node.isBlock) {
    return `${effectiveModifier}${indent}${node.header};`;
  }

  if (node.children.length === 0) {
    return `${effectiveModifier}${indent}${node.header} {}`;
  }

  const inner = node.children
    .map((child) => serializeCsgNode(child, false, stripModifiersInDescendants, indentLevel + 1))
    .join('\n');

  return `${effectiveModifier}${indent}${node.header} {\n${inner}\n${indent}}`;
}

function wrapWithAncestors(body: string, ancestors: string[]): string {
  let result = body;
  for (let i = ancestors.length - 1; i >= 0; i--) {
    result = `${ancestors[i]} {\n${result}\n}`;
  }
  return result;
}

/**
 * Extracts standalone compilable OpenSCAD snippets for `#` (debug highlight)
 * and `%` (background/ghost) geometry from evaluated `-o .csg` text.
 */
export function extractCsgDebugScad(csgText: string): ExtractedDebugScad {
  if (!csgText || (!csgText.includes('#') && !csgText.includes('%'))) {
    return {
      hasHighlight: false,
      hasBackground: false,
      highlightScad: '',
      backgroundScad: ''
    };
  }

  const { nodes } = parseStatements(csgText, 0, false);
  const highlightBlocks: string[] = [];
  const backgroundBlocks: string[] = [];

  const visit = (
    node: CsgNode,
    ancestorWrappers: string[],
    insideHighlight: boolean,
    insideBackground: boolean
  ) => {
    const startsHighlight = node.modifier === '#' && !insideHighlight;
    const startsBackground = node.modifier === '%' && !insideBackground;

    if (startsHighlight) {
      const body = serializeCsgNode(node, true, new Set<CsgModifier>(['#']));
      highlightBlocks.push(wrapWithAncestors(body, ancestorWrappers));
    }

    if (startsBackground) {
      const body = serializeCsgNode(node, true, new Set<CsgModifier>(['#']));
      backgroundBlocks.push(wrapWithAncestors(body, ancestorWrappers));
    }

    const nextHighlight = insideHighlight || node.modifier === '#';
    const nextBackground = insideBackground || node.modifier === '%';
    const nextWrappers = SPATIAL_WRAPPERS.has(node.name)
      ? [...ancestorWrappers, node.header]
      : ancestorWrappers;

    for (const child of node.children) {
      visit(child, nextWrappers, nextHighlight, nextBackground);
    }
  };

  for (const rootNode of nodes) {
    visit(rootNode, [], false, false);
  }

  return {
    hasHighlight: highlightBlocks.length > 0,
    hasBackground: backgroundBlocks.length > 0,
    highlightScad: highlightBlocks.join('\n'),
    backgroundScad: backgroundBlocks.join('\n')
  };
}
