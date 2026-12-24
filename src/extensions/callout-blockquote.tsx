import { Blockquote } from '@tiptap/extension-blockquote';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
  type NodeViewProps
} from '@tiptap/react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  Info,
  Lightbulb,
  OctagonAlert
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import './callout.css';

export type CalloutType = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export const CALLOUT_TYPES: CalloutType[] = ['note', 'tip', 'important', 'warning', 'caution'];

export const CALLOUT_META: Record<
  CalloutType,
  { label: string; Icon: React.ComponentType<{ size?: number }> }
> = {
  note: { label: '说明', Icon: Info },
  tip: { label: '提示', Icon: Lightbulb },
  important: { label: '重点', Icon: AlertCircle },
  warning: { label: '注意', Icon: AlertTriangle },
  caution: { label: '警告', Icon: OctagonAlert }
};

export const CALLOUT_MARKER_RE = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i;

export function normalizeCalloutType(raw: unknown): CalloutType | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const lower = raw.trim().toLowerCase() as CalloutType;
  return CALLOUT_TYPES.includes(lower) ? lower : null;
}

const CalloutNodeView: React.FC<NodeViewProps> = ({ node, editor, updateAttributes }) => {
  const calloutType = normalizeCalloutType(node.attrs?.calloutType);
  const editable = useEditorState({ editor, selector: ctx => ctx.editor.isEditable });
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleOutsideClick = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpen]);

  if (!calloutType) {
    return (
      <NodeViewWrapper as="blockquote">
        <NodeViewContent />
      </NodeViewWrapper>
    );
  }

  const meta = CALLOUT_META[calloutType];
  const { Icon } = meta;

  return (
    <NodeViewWrapper
      as="div"
      className="atiptap-callout"
      data-callout={calloutType}
      data-testid={`markdown-callout-${calloutType}`}
    >
      <div
        ref={headerRef}
        className="atiptap-callout__header"
        contentEditable={false}
        data-callout-ui="true"
      >
        {editable ? (
          <button
            type="button"
            className="atiptap-callout__title atiptap-callout__title--editable"
            onClick={() => setMenuOpen(open => !open)}
          >
            <Icon size={14} />
            <span>{meta.label}</span>
            <ChevronDown size={12} />
          </button>
        ) : (
          <span className="atiptap-callout__title">
            <Icon size={14} />
            <span>{meta.label}</span>
          </span>
        )}
        {editable && menuOpen ? (
          <div className="atiptap-callout__menu">
            {CALLOUT_TYPES.map(type => {
              const optionMeta = CALLOUT_META[type];
              const OptionIcon = optionMeta.Icon;
              return (
                <button
                  key={type}
                  type="button"
                  className="atiptap-callout__menu-item"
                  onClick={() => {
                    updateAttributes({ calloutType: type });
                    setMenuOpen(false);
                  }}
                >
                  <OptionIcon size={14} />
                  <span>{optionMeta.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              className="atiptap-callout__menu-item"
              onClick={() => {
                updateAttributes({ calloutType: null });
                setMenuOpen(false);
              }}
            >
              <span>转为普通引用</span>
            </button>
          </div>
        ) : null}
      </div>
      <NodeViewContent className="atiptap-callout__body" />
    </NodeViewWrapper>
  );
};

/** 从 DOM 解析结果中识别并剥离 blockquote 首行 `[!TYPE]` GFM Callout 标记 */
function transformBlockquoteDom(element: HTMLElement): void {
  const blockquotes = element.querySelectorAll('blockquote');
  blockquotes.forEach(bq => {
    const firstEl = bq.firstElementChild;
    if (!firstEl || firstEl.tagName !== 'P') {
      return;
    }
    const firstNode = firstEl.firstChild;
    if (!firstNode || firstNode.nodeType !== Node.TEXT_NODE) {
      return;
    }
    const rawText = firstNode.textContent || '';
    const match = CALLOUT_MARKER_RE.exec(rawText);
    if (!match) {
      return;
    }
    const kind = match[1].toLowerCase() as CalloutType;
    bq.setAttribute('data-callout', kind);

    const rest = rawText.slice(match[0].length);
    if (rest.length > 0) {
      firstNode.textContent = rest.replace(/^\r?\n/, '');
    } else {
      const nextSibling = firstNode.nextSibling;
      firstEl.removeChild(firstNode);
      if (nextSibling && nextSibling.nodeName === 'BR') {
        firstEl.removeChild(nextSibling);
      } else if (
        nextSibling &&
        nextSibling.nodeType === Node.TEXT_NODE &&
        nextSibling.textContent
      ) {
        nextSibling.textContent = nextSibling.textContent.replace(/^\r?\n/, '');
      }
    }

    // 首段被清空且后续还有其他块级元素时移除空首段；若仅有这一段则保留以符合 block+ schema
    if (!firstEl.textContent?.trim() && firstEl.children.length === 0 && bq.children.length > 1) {
      bq.removeChild(firstEl);
    }
  });
}

/**
 * 增强版 Blockquote：支持 GFM Callout（[!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION]）。
 * 普通引用块行为与样式保持 100% 兼容。
 */
export const CalloutBlockquote = Blockquote.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      calloutType: {
        default: null,
        parseHTML: element => normalizeCalloutType(element.getAttribute('data-callout')),
        renderHTML: attributes => {
          const kind = normalizeCalloutType(attributes.calloutType);
          return kind ? { 'data-callout': kind } : {};
        }
      }
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target;
        return target instanceof Element && Boolean(target.closest('[data-callout-ui="true"]'));
      }
    });
  },

  addStorage() {
    return {
      ...this.parent?.(),
      markdown: {
        serialize(state: any, node: any) {
          const kind = normalizeCalloutType(node.attrs?.calloutType);
          if (kind) {
            state.wrapBlock('> ', null, node, () => {
              state.write(`[!${kind.toUpperCase()}]`);
              state.ensureNewLine();
              state.renderContent(node);
            });
            return;
          }
          state.wrapBlock('> ', null, node, () => state.renderContent(node));
        },
        parse: {
          updateDOM(element: HTMLElement) {
            transformBlockquoteDom(element);
          }
        }
      }
    };
  }
});
