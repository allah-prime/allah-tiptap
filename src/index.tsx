export { mockFileUploader, mockImgUploader } from './ATiptapEdit';
export type { IATiptapContentMode, IATiptapProps } from './ATiptapEdit';

export { default as ANotion } from './ANotion';
export type { IANotionProps } from './ANotion';
export { NOTION_THEME_CLASS, getSlashMenuItems, useNotionThemeRootProps } from './notion-like';
export type {
  BlockIcon,
  BlockMenuExtraContext,
  FileKind,
  FileNodeInfo,
  FileNodeRenderProps,
  FileRenderers,
  FileUploadAcceptPreset,
  MentionItemsContext,
  MentionItemsResolver,
  MentionSuggestionItem,
  NotionContentMode,
  NotionCssVars,
  OutlineMode,
  SlashSuggestionItem
} from './notion-like';

export {
  CodeBlockRendererProvider,
  RichCodeBlock,
  STREAMING_FENCE_PREFIX,
  parseStreamingLanguage,
  resolveCodeBlockRenderer,
  useCodeBlockRenderers
} from './code-block';
export type {
  CodeBlockRendererDef,
  CodeBlockRendererProps,
  CodeBlockRendererProviderProps,
  CodeBlockRenderers,
  CodeBlockSourceEditorProps
} from './code-block';

export { CALLOUT_META, CALLOUT_TYPES, CalloutBlockquote } from './extensions/callout-blockquote';
export type { CalloutType } from './extensions/callout-blockquote';
export { BlockMath, InlineMath, MathExtension, loadKatex } from './extensions/math-extension';
export {
  STREAMING_PATCH_META,
  applyStreamingMarkdownPatch,
  maskUnclosedStreamingFence,
  parseMarkdownToDoc,
  resetEditorHistoryKeepDoc,
  useStreamingMarkdown
} from './streaming/streaming-markdown';

export { ATiptapEditor } from './editor';
export type { ATiptapEditorOptions, IContent, IContent2, IMark, ITiptapJson } from './editor';

export { generateDirectoryTree, jsonToDom, paragraphTypes } from './utils/TiptapUtils';

export {
  default as TiptapRender,
  getUrlParams,
  type ILinkRender,
  type IRenderConfig
} from './utils/TiptapRender';
export { default as TiptapRenderFactory } from './utils/TiptapRenderFactory';

import ATiptap from './ATiptap';

export default ATiptap;
