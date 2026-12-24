import { Extension, Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
  type NodeViewProps
} from '@tiptap/react';
import React, { useEffect, useState } from 'react';
import './math.css';

interface KatexLike {
  renderToString: (latex: string, options?: Record<string, unknown>) => string;
}

let cachedKatex: KatexLike | null = null;
let katexLoadFailed = false;
let katexLoadPromise: Promise<KatexLike | null> | null = null;

/** 按需动态加载可选 peer 依赖 katex；缺失时降级为源码展示，不阻塞构建 */
export function loadKatex(): Promise<KatexLike | null> {
  if (cachedKatex) {
    return Promise.resolve(cachedKatex);
  }
  if (katexLoadFailed) {
    return Promise.resolve(null);
  }
  if (!katexLoadPromise) {
    katexLoadPromise = import('katex')
      .then(mod => {
        const instance = ((mod as any).default || mod) as KatexLike;
        if (instance && typeof instance.renderToString === 'function') {
          cachedKatex = instance;
          return instance;
        }
        katexLoadFailed = true;
        return null;
      })
      .catch(() => {
        katexLoadFailed = true;
        return null;
      });
  }
  return katexLoadPromise;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function installMarkdownItMathRules(md: any): void {
  if (!md || md.__atiptapMathRulesInstalled) {
    return;
  }
  md.__atiptapMathRulesInstalled = true;

  // 行内公式：$...$（避免误伤 $$ 与纯货币金额如 $100）
  md.inline.ruler.after('escape', 'atiptap_math_inline', (state: any, silent: boolean) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x24 /* $ */) {
      return false;
    }
    if (state.src.charCodeAt(start + 1) === 0x24 /* $$ */) {
      return false;
    }
    const nextChar = state.src.charAt(start + 1);
    if (!nextChar || /\s/.test(nextChar)) {
      return false;
    }

    let pos = start + 1;
    let found = -1;
    while (pos < state.posMax) {
      const ch = state.src.charCodeAt(pos);
      if (ch === 0x5c /* \ */) {
        pos += 2;
        continue;
      }
      if (ch === 0x0a /* newline */) {
        return false;
      }
      if (ch === 0x24 /* $ */) {
        found = pos;
        break;
      }
      pos += 1;
    }

    if (found < 0) {
      return false;
    }
    const latex = state.src.slice(start + 1, found);
    if (!latex || /\s$/.test(latex)) {
      return false;
    }
    // 闭合 $ 后若紧跟数字，大概率是金额区间写法，放过不识别
    const afterChar = state.src.charAt(found + 1);
    if (afterChar && /[0-9]/.test(afterChar)) {
      return false;
    }
    // 若内容全是数字与逗号/小数点且闭合后不是字母/标点边界，避免误伤 "$100 + $200"
    if (/^\d[\d,.\s]*$/.test(latex)) {
      return false;
    }

    if (!silent) {
      const token = state.push('atiptap_math_inline', 'math', 0);
      token.content = latex;
      token.markup = '$';
    }
    state.pos = found + 1;
    return true;
  });

  // 块级公式：单行 $$...$$ 或多行 $$\n...\n$$
  md.block.ruler.after(
    'blockquote',
    'atiptap_math_block',
    (state: any, startLine: number, endLine: number, silent: boolean) => {
      let pos = state.bMarks[startLine] + state.tShift[startLine];
      const max = state.eMarks[startLine];
      if (pos + 2 > max || state.src.slice(pos, pos + 2) !== '$$') {
        return false;
      }

      pos += 2;
      const firstLine = state.src.slice(pos, max);

      // 单行形式：$$ E = mc^2 $$
      if (firstLine.trim().endsWith('$$')) {
        const inner = firstLine.trim().slice(0, -2).trim();
        if (!inner) {
          return false;
        }
        if (silent) {
          return true;
        }
        state.line = startLine + 1;
        const token = state.push('atiptap_math_block', 'math', 0);
        token.block = true;
        token.content = inner;
        token.markup = '$$';
        token.map = [startLine, state.line];
        return true;
      }

      let nextLine = startLine;
      let foundClose = false;
      let lastLineContent = '';
      while (nextLine + 1 < endLine) {
        nextLine += 1;
        const lineStart = state.bMarks[nextLine] + state.tShift[nextLine];
        const lineEnd = state.eMarks[nextLine];
        const text = state.src.slice(lineStart, lineEnd);
        if (text.trim().endsWith('$$')) {
          lastLineContent = text.trim().slice(0, -2).trim();
          foundClose = true;
          break;
        }
      }

      if (!foundClose) {
        return false;
      }
      if (silent) {
        return true;
      }

      const middle =
        nextLine > startLine + 1
          ? state.getLines(startLine + 1, nextLine, state.tShift[startLine], false)
          : '';
      const combined = [firstLine.trim(), middle.trim(), lastLineContent]
        .filter(Boolean)
        .join('\n')
        .trim();

      state.line = nextLine + 1;
      const token = state.push('atiptap_math_block', 'math', 0);
      token.block = true;
      token.content = combined;
      token.markup = '$$';
      token.map = [startLine, state.line];
      return true;
    },
    { alt: ['paragraph', 'reference', 'blockquote', 'list'] }
  );

  md.renderer.rules['atiptap_math_inline'] = (tokens: any[], idx: number) => {
    const latex = escapeHtmlAttr(String(tokens[idx].content || ''));
    return `<span data-type="inline-math" data-latex="${latex}"></span>`;
  };

  md.renderer.rules['atiptap_math_block'] = (tokens: any[], idx: number) => {
    const latex = escapeHtmlAttr(String(tokens[idx].content || ''));
    return `<div data-type="block-math" data-latex="${latex}"></div>`;
  };
}

export const MathContent: React.FC<{ latex: string; displayMode: boolean }> = ({
  latex,
  displayMode
}) => {
  const [katexApi, setKatexApi] = useState<KatexLike | null>(cachedKatex);
  const [missing, setMissing] = useState(katexLoadFailed);

  useEffect(() => {
    if (katexApi || missing) {
      return;
    }
    let cancelled = false;
    void loadKatex().then(api => {
      if (cancelled) {
        return;
      }
      if (api) {
        setKatexApi(api);
      } else {
        setMissing(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [katexApi, missing]);

  if (!katexApi) {
    return (
      <code className="atiptap-math-fallback" data-math-fallback="true">
        {displayMode ? `$$${latex}$$` : `$${latex}$`}
      </code>
    );
  }

  let html = '';
  try {
    html = katexApi.renderToString(latex || '', {
      displayMode,
      throwOnError: false,
      strict: 'ignore'
    });
  } catch {
    return <code className="atiptap-math-fallback">{latex}</code>;
  }

  return <span dangerouslySetInnerHTML={{ __html: html }} />;
};

const InlineMathNodeView: React.FC<NodeViewProps> = ({ node, editor, updateAttributes }) => {
  const latex = String(node.attrs?.latex || '');
  const editable = useEditorState({ editor, selector: ctx => ctx.editor.isEditable });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  const commit = () => {
    updateAttributes({ latex: draft });
    setEditing(false);
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`atiptap-math-inline${editable ? ' atiptap-math-inline--editable' : ''}`}
      data-type="inline-math"
      data-latex={latex}
      contentEditable={false}
      onClick={() => {
        if (editable && !editing) {
          setEditing(true);
        }
      }}
    >
      {editable && editing ? (
        <input
          autoFocus
          className="atiptap-math-editor-inline"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(latex);
              setEditing(false);
            }
          }}
        />
      ) : (
        <MathContent latex={latex} displayMode={false} />
      )}
    </NodeViewWrapper>
  );
};

const BlockMathNodeView: React.FC<NodeViewProps> = ({ node, editor, updateAttributes }) => {
  const latex = String(node.attrs?.latex || '');
  const editable = useEditorState({ editor, selector: ctx => ctx.editor.isEditable });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  const commit = () => {
    updateAttributes({ latex: draft });
    setEditing(false);
  };

  return (
    <NodeViewWrapper
      as="div"
      className={`atiptap-math-block${editable ? ' atiptap-math-block--editable' : ''}`}
      data-type="block-math"
      data-latex={latex}
      contentEditable={false}
      onClick={() => {
        if (editable && !editing) {
          setEditing(true);
        }
      }}
    >
      {editable && editing ? (
        <textarea
          autoFocus
          className="atiptap-math-editor-block"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(latex);
              setEditing(false);
            }
          }}
        />
      ) : (
        <MathContent latex={latex} displayMode />
      )}
    </NodeViewWrapper>
  );
};

export const InlineMath = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: element => element.getAttribute('data-latex') || '',
        renderHTML: attributes => ({ 'data-latex': attributes.latex || '' })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="inline-math"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'inline-math' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(InlineMathNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target;
        return target instanceof HTMLInputElement;
      }
    });
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: any, node: any) {
          state.write(`$${node.attrs?.latex || ''}$`);
        },
        parse: {
          setup(md: any) {
            installMarkdownItMathRules(md);
          }
        }
      }
    };
  }
});

export const BlockMath = Node.create({
  name: 'blockMath',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: element => element.getAttribute('data-latex') || '',
        renderHTML: attributes => ({ 'data-latex': attributes.latex || '' })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="block-math"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'block-math' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BlockMathNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target;
        return target instanceof HTMLTextAreaElement;
      }
    });
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: any, node: any) {
          state.write(`$$\n${node.attrs?.latex || ''}\n$$`);
          state.closeBlock(node);
        },
        parse: {
          setup(md: any) {
            installMarkdownItMathRules(md);
          }
        }
      }
    };
  }
});

/** LaTeX 数学公式扩展（行内 $...$ 与块级 $$...$$），katex 动态按需加载 */
export const MathExtension = Extension.create({
  name: 'atiptapMath',

  addExtensions() {
    return [InlineMath, BlockMath];
  }
});
