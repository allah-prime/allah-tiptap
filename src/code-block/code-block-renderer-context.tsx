import React, { createContext, useContext } from 'react';

/** 流式未闭合围栏的语言哨兵前缀；序列化回 Markdown 时会自动剥离 */
export const STREAMING_FENCE_PREFIX = '__streaming__:';

export interface CodeBlockRendererProps {
  language: string;
  code: string;
  editable: boolean;
  /** 是否处于流式未闭合占位态 */
  streaming?: boolean;
  /** 编辑器内回写源码 */
  onChangeCode: (nextCode: string) => void;
  /** 切回块内源码编辑态 */
  onSwitchToSource: () => void;
}

export interface CodeBlockSourceEditorProps {
  language: string;
  code: string;
  onSave: (nextCode: string) => void;
  onClose: () => void;
}

export interface CodeBlockRendererDef {
  /** 展示标签，如「交互图表」「受控卡片」「沙箱小工具」 */
  label: string;
  /** 富视图渲染组件 */
  render: React.ComponentType<CodeBlockRendererProps>;
  /** 可选：外部源码编辑弹窗（供上层 UI 库接入 MonacoEditor） */
  renderSourceEditor?: React.ComponentType<CodeBlockSourceEditorProps>;
  /** 是否启用视口懒渲染（默认 true） */
  lazy?: boolean;
}

export type CodeBlockRenderers = Record<string, CodeBlockRendererDef>;

const CodeBlockRendererContext = createContext<CodeBlockRenderers | undefined>(undefined);

export interface CodeBlockRendererProviderProps {
  renderers?: CodeBlockRenderers;
  children: React.ReactNode;
}

/** 注入代码块富视图渲染器映射（保持内核零 Antd、零图表库依赖） */
export const CodeBlockRendererProvider: React.FC<CodeBlockRendererProviderProps> = ({
  renderers,
  children
}) => (
  <CodeBlockRendererContext.Provider value={renderers}>
    {children}
  </CodeBlockRendererContext.Provider>
);

export function useCodeBlockRenderers(): CodeBlockRenderers | undefined {
  return useContext(CodeBlockRendererContext);
}

/** 解析代码块语言属性中的流式哨兵前缀 */
export function parseStreamingLanguage(rawLang?: string | null): {
  isStreaming: boolean;
  language: string;
} {
  const trimmed = (rawLang || '').trim();
  if (trimmed.startsWith(STREAMING_FENCE_PREFIX)) {
    return {
      isStreaming: true,
      language: trimmed.slice(STREAMING_FENCE_PREFIX.length).trim()
    };
  }
  return {
    isStreaming: false,
    language: trimmed
  };
}

/** 优先精确匹配，再按小写匹配已注册的代码块渲染器 */
export function resolveCodeBlockRenderer(
  renderers: CodeBlockRenderers | undefined,
  rawLang?: string | null
): CodeBlockRendererDef | undefined {
  if (!renderers) {
    return undefined;
  }
  const { language } = parseStreamingLanguage(rawLang);
  if (!language) {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(renderers, language)) {
    return renderers[language];
  }
  const lower = language.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(renderers, lower)) {
    return renderers[lower];
  }
  return undefined;
}

/** 获取已注册语言集合（含原始大小写与小写） */
export function collectRegisteredLanguages(renderers?: CodeBlockRenderers): Set<string> {
  const result = new Set<string>();
  if (!renderers) {
    return result;
  }
  Object.keys(renderers).forEach(key => {
    const trimmed = key.trim();
    if (trimmed) {
      result.add(trimmed);
      result.add(trimmed.toLowerCase());
    }
  });
  return result;
}
