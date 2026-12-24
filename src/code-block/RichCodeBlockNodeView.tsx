import { Fragment } from '@tiptap/pm/model';
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type NodeViewProps
} from '@tiptap/react';
import { Code2, Copy, Eye, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  parseStreamingLanguage,
  resolveCodeBlockRenderer,
  useCodeBlockRenderers
} from './code-block-renderer-context';
import './rich-code-block.css';

interface ErrorBoundaryProps {
  resetKey: string;
  onError: () => void;
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class RichCodeErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('[RichCodeBlock] renderer error:', error);
    this.props.onError();
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

/**
 * 双态代码块 NodeView：
 * - 未命中已注册渲染器时保持原生 lowlight `<pre><code>` 行为；
 * - 命中时支持流式占位遮罩、视口懒渲染、ErrorBoundary 回退源码、弹窗或块内源码双态编辑。
 * - `<NodeViewContent as="code" />` 始终保持挂载，避免 ProseMirror contentDOM 脱离。
 */
export const RichCodeBlockNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
  deleteNode,
  selected
}) => {
  const renderers = useCodeBlockRenderers();
  const { isStreaming, language } = parseStreamingLanguage(node.attrs?.language);
  const rendererDef = resolveCodeBlockRenderer(renderers, node.attrs?.language);
  const code = node.textContent || '';
  const editable = useEditorState({ editor, selector: ctx => ctx.editor.isEditable });

  const [showInlineSource, setShowInlineSource] = useState(false);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [renderFailed, setRenderFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const shouldLazy = rendererDef ? rendererDef.lazy !== false : false;
  const [lazyMounted, setLazyMounted] = useState(
    () => !shouldLazy || typeof IntersectionObserver === 'undefined'
  );
  const lazyRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    setRenderFailed(false);
  }, [language, code]);

  useEffect(() => {
    if (!editable) {
      setShowInlineSource(false);
      setSourceModalOpen(false);
    }
  }, [editable]);

  useEffect(() => {
    if (!rendererDef || isStreaming || lazyMounted) {
      return;
    }
    if (!shouldLazy || typeof IntersectionObserver === 'undefined') {
      setLazyMounted(true);
      return;
    }
    const target = lazyRef.current;
    if (!target) {
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setLazyMounted(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [rendererDef, isStreaming, lazyMounted, shouldLazy]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleChangeCode = useCallback(
    (nextCode: string) => {
      const pos = typeof getPos === 'function' ? getPos() : undefined;
      if (typeof pos !== 'number' || !editor || editor.isDestroyed) {
        return;
      }
      const { tr, schema } = editor.state;
      const from = pos + 1;
      const to = pos + 1 + node.content.size;
      tr.replaceWith(from, to, nextCode ? schema.text(nextCode) : Fragment.empty);
      editor.view.dispatch(tr);
    },
    [editor, getPos, node.content.size]
  );

  const handleEditSource = useCallback(() => {
    if (rendererDef?.renderSourceEditor) {
      setSourceModalOpen(true);
      return;
    }
    setShowInlineSource(true);
  }, [rendererDef]);

  const handleCopy = useCallback(() => {
    void copyText(code).then(ok => {
      if (!ok) {
        return;
      }
      setCopied(true);
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    });
  }, [code]);

  const codeClassName = language ? `language-${language}` : undefined;

  if (!rendererDef) {
    return (
      <NodeViewWrapper as="div" className="atiptap-code-block-plain">
        <pre>
          <NodeViewContent as={'code' as any} className={codeClassName} />
        </pre>
      </NodeViewWrapper>
    );
  }

  const RendererComponent = rendererDef.render;
  const SourceEditorComponent = rendererDef.renderSourceEditor;
  const showingSource = !isStreaming && (showInlineSource || renderFailed);

  return (
    <NodeViewWrapper
      as="div"
      className={`atiptap-rich-code-wrapper${selected ? ' is-selected' : ''}`}
      data-rich-code-lang={language}
    >
      {isStreaming ? (
        <div
          contentEditable={false}
          data-testid="atiptap-streaming-fence-placeholder"
          data-streaming-lang={language}
          data-rich-code-preview="true"
          className="atiptap-streaming-placeholder"
        >
          <span className="atiptap-streaming-dot" aria-hidden="true" />
          <span>正在生成{rendererDef.label}…</span>
        </div>
      ) : null}

      {!isStreaming && !showingSource ? (
        <div
          ref={lazyRef}
          contentEditable={false}
          data-rich-code-preview="true"
          className="atiptap-rich-code-preview"
        >
          {editable ? (
            <div className="atiptap-rich-code-toolbar" contentEditable={false}>
              <span className="atiptap-rich-code-badge">{rendererDef.label}</span>
              <button
                type="button"
                className="atiptap-rich-code-btn"
                data-testid="atiptap-rich-code-edit"
                onClick={handleEditSource}
              >
                <Code2 size={12} />
                <span>编辑源码</span>
              </button>
              <button
                type="button"
                className="atiptap-rich-code-btn"
                data-testid="atiptap-rich-code-copy"
                onClick={handleCopy}
              >
                <Copy size={12} />
                <span>{copied ? '已复制' : '复制'}</span>
              </button>
              <button
                type="button"
                className="atiptap-rich-code-btn atiptap-rich-code-btn--danger"
                data-testid="atiptap-rich-code-delete"
                onClick={() => deleteNode()}
              >
                <Trash2 size={12} />
                <span>删除</span>
              </button>
            </div>
          ) : null}

          {lazyMounted ? (
            <RichCodeErrorBoundary
              resetKey={`${language}:${code}`}
              onError={() => setRenderFailed(true)}
              fallback={
                <div className="atiptap-rich-code-lazy-placeholder">
                  {rendererDef.label}渲染异常，正在切换源码视图…
                </div>
              }
            >
              <RendererComponent
                language={language}
                code={code}
                editable={editable}
                streaming={false}
                onChangeCode={handleChangeCode}
                onSwitchToSource={() => setShowInlineSource(true)}
              />
            </RichCodeErrorBoundary>
          ) : (
            <div className="atiptap-rich-code-lazy-placeholder">正在准备{rendererDef.label}…</div>
          )}
        </div>
      ) : null}

      {showingSource ? (
        <div
          contentEditable={false}
          className={
            renderFailed ? 'atiptap-rich-code-error-bar' : 'atiptap-rich-code-source-header'
          }
        >
          <span>
            {renderFailed
              ? `${rendererDef.label}渲染失败，已自动回退为源码视图`
              : `${rendererDef.label}源码（${language}）`}
          </span>
          <button
            type="button"
            className="atiptap-rich-code-btn"
            data-testid="atiptap-rich-code-preview-btn"
            onClick={() => {
              setRenderFailed(false);
              setShowInlineSource(false);
            }}
          >
            <Eye size={12} />
            <span>返回富视图</span>
          </button>
        </div>
      ) : null}

      {/* contentDOM 必须始终保持挂载在 NodeViewWrapper 内，通过 display 切换显隐 */}
      <pre style={{ display: showingSource ? 'block' : 'none' }}>
        <NodeViewContent as={'code' as any} className={codeClassName} />
      </pre>

      {sourceModalOpen && SourceEditorComponent ? (
        <div contentEditable={false} data-rich-code-preview="true">
          <SourceEditorComponent
            language={language}
            code={code}
            onSave={nextCode => {
              handleChangeCode(nextCode);
              setSourceModalOpen(false);
            }}
            onClose={() => setSourceModalOpen(false)}
          />
        </div>
      ) : null}
    </NodeViewWrapper>
  );
};
