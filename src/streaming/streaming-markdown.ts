import { elementFromString, type Editor } from '@tiptap/core';
import { DOMParser, Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { useEffect, useRef } from 'react';
import {
  STREAMING_FENCE_PREFIX,
  collectRegisteredLanguages,
  type CodeBlockRenderers
} from '../code-block/code-block-renderer-context';

export const STREAMING_PATCH_META = 'streamingPatch';

const OPEN_FENCE_RE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/;
const PARTIAL_OPEN_FENCE_RE = /^ {0,3}(`{3,}|~{3,})[a-zA-Z0-9_:-]*$/;

/**
 * 在 SSE 流式输出期间遮罩尾部未闭合的代码围栏：
 * - 若未闭合围栏的语言命中已注册渲染器，为其打上 `__streaming__:<lang>` 哨兵并临时补齐闭合围栏，
 *   防止半截 JSON / SVG / iframe 被挂载渲染；
 * - 若为普通代码围栏，仅临时补齐闭合围栏，保持流式代码高亮；
 * - 若最末一行是无换行结尾的残缺开启围栏（如 ```` ```vis-ch ````），暂扣该行避免闪烁成普通段落。
 */
export function maskUnclosedStreamingFence(
  markdown: string,
  registeredLangs: ReadonlySet<string>
): string {
  if (!markdown) {
    return markdown;
  }

  const lines = markdown.split('\n');
  let openIndex = -1;
  let fenceChar = '';
  let fenceLen = 0;
  let openLang = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/\r$/, '');
    if (openIndex < 0) {
      const match = OPEN_FENCE_RE.exec(line);
      if (match) {
        const marker = match[1];
        const info = (match[2] || '').trim();
        // 反引号围栏的 info string 不能包含反引号（避免误判行内代码块）
        if (marker[0] === '`' && info.includes('`')) {
          continue;
        }
        openIndex = i;
        fenceChar = marker[0];
        fenceLen = marker.length;
        openLang = info.split(/\s+/)[0] || '';
      }
      continue;
    }

    const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
    if (closeRe.test(line)) {
      openIndex = -1;
      fenceChar = '';
      fenceLen = 0;
      openLang = '';
    }
  }

  if (openIndex >= 0) {
    const isRegistered =
      Boolean(openLang) &&
      (registeredLangs.has(openLang) || registeredLangs.has(openLang.toLowerCase()));
    const closing = fenceChar.repeat(fenceLen);
    // 最末行尚无换行的残缺围栏（如 vis-ch）：暂扣，避免闪出空代码块
    if (
      !isRegistered &&
      openIndex === lines.length - 1 &&
      PARTIAL_OPEN_FENCE_RE.test(lines[openIndex].replace(/\r$/, ''))
    ) {
      return lines.slice(0, -1).join('\n');
    }
    if (isRegistered) {
      const maskedLines = lines.slice();
      const indent = /^ */.exec(maskedLines[openIndex])?.[0] || '';
      maskedLines[openIndex] = `${indent}${closing}${STREAMING_FENCE_PREFIX}${openLang}`;
      return `${maskedLines.join('\n')}\n${closing}`;
    }
    return `${markdown}\n${closing}`;
  }

  // 文档末尾正在逐字输入的残缺开启围栏（无换行符结尾）
  const lastLine = lines[lines.length - 1].replace(/\r$/, '');
  if (lastLine && PARTIAL_OPEN_FENCE_RE.test(lastLine)) {
    return lines.slice(0, -1).join('\n');
  }

  return markdown;
}

/** 将 Markdown 字符串解析为 ProseMirror 文档节点（不直接触发编辑器重绘） */
export function parseMarkdownToDoc(
  editor: Editor,
  markdown: string,
  transformBeforeParse?: (md: string) => string
): ProseMirrorNode | null {
  const parserApi = (editor.storage as any)?.markdown?.parser;
  if (!parserApi?.parse) {
    return null;
  }
  const prepared = transformBeforeParse ? transformBeforeParse(markdown) : markdown;
  const html = parserApi.parse(prepared, { inline: false });
  if (typeof html !== 'string') {
    return null;
  }
  const element = elementFromString(html);
  const pmParser = DOMParser.fromSchema(editor.schema);
  return pmParser.parse(element, {});
}

/**
 * 顶层块增量 Diff Patch：
 * 从索引 0 逐块比对 oldDoc 与 newDoc，仅以单次 Transaction 替换首个变化块及其后内容，
 * 并标记 addToHistory: false + streamingPatch: true，确保上方已完成块零卸载、零闪烁、不污染撤销栈。
 */
export function applyStreamingMarkdownPatch(editor: Editor, newDoc: ProseMirrorNode): boolean {
  if (!editor || editor.isDestroyed) {
    return false;
  }

  const oldDoc = editor.state.doc;
  const sharedCount = Math.min(oldDoc.childCount, newDoc.childCount);
  let firstDiff = 0;

  while (firstDiff < sharedCount && oldDoc.child(firstDiff).eq(newDoc.child(firstDiff))) {
    firstDiff += 1;
  }

  // 兼容 TrailingNode 自动补在文档末尾的空段落，避免无意义替换
  if (
    firstDiff === newDoc.childCount &&
    oldDoc.childCount === newDoc.childCount + 1 &&
    oldDoc.lastChild?.type.name === 'paragraph' &&
    oldDoc.lastChild.content.size === 0
  ) {
    return false;
  }

  if (firstDiff === oldDoc.childCount && firstDiff === newDoc.childCount) {
    return false;
  }

  let replaceFrom = 0;
  for (let i = 0; i < firstDiff; i += 1) {
    replaceFrom += oldDoc.child(i).nodeSize;
  }
  const replaceTo = oldDoc.content.size;

  const sliceNodes: ProseMirrorNode[] = [];
  for (let i = firstDiff; i < newDoc.childCount; i += 1) {
    sliceNodes.push(newDoc.child(i));
  }

  const tr = editor.state.tr.replaceWith(
    replaceFrom,
    replaceTo,
    sliceNodes.length > 0 ? Fragment.fromArray(sliceNodes) : Fragment.empty
  );
  tr.setMeta('addToHistory', false);
  tr.setMeta(STREAMING_PATCH_META, true);
  editor.view.dispatch(tr);
  return true;
}

/** 重置撤销/重做历史栈并保持当前 doc 实例引用不变（零 DOM 卸载） */
export function resetEditorHistoryKeepDoc(editor: Editor | null | undefined): void {
  if (!editor || editor.isDestroyed || !editor.view) {
    return;
  }
  const cleanState = EditorState.create({
    doc: editor.state.doc,
    selection: editor.state.selection,
    plugins: editor.state.plugins
  });
  editor.view.updateState(cleanState);
}

export interface UseStreamingMarkdownOptions {
  editor: Editor | null;
  value: any;
  mode: string;
  streaming: boolean;
  editable: boolean;
  codeBlockRenderers?: CodeBlockRenderers;
  isReady: boolean;
  throttleMs?: number;
  transformBeforeParse?: (md: string) => string;
  onSyncValue?: (val: string) => void;
}

/**
 * SSE 流式逐字灌入调度 Hook：
 * - streaming === true 时 100ms Leading + Trailing 节流，配合未闭合围栏遮罩与增量 Diff Patch；
 * - streaming 从 true 切换为 false 时立刻 flush 最终完整文本并恢复可编辑性。
 */
export function useStreamingMarkdown({
  editor,
  value,
  mode,
  streaming,
  editable,
  codeBlockRenderers,
  isReady,
  throttleMs = 100,
  transformBeforeParse,
  onSyncValue
}: UseStreamingMarkdownOptions): void {
  const prevStreamingRef = useRef(false);
  const lastExecAtRef = useRef(0);
  const timerRef = useRef<number | undefined>(undefined);
  const latestValueRef = useRef<string>('');
  const registeredLangsRef = useRef<Set<string>>(new Set());
  const transformRef = useRef(transformBeforeParse);
  const onSyncValueRef = useRef(onSyncValue);

  registeredLangsRef.current = collectRegisteredLanguages(codeBlockRenderers);
  transformRef.current = transformBeforeParse;
  onSyncValueRef.current = onSyncValue;

  const applyPatch = (rawMarkdown: string, maskUnclosed: boolean) => {
    if (!editor || editor.isDestroyed) {
      return;
    }
    const input = maskUnclosed
      ? maskUnclosedStreamingFence(rawMarkdown, registeredLangsRef.current)
      : rawMarkdown;
    const nextDoc = parseMarkdownToDoc(editor, input, transformRef.current);
    if (nextDoc) {
      applyStreamingMarkdownPatch(editor, nextDoc);
    }
    onSyncValueRef.current?.(rawMarkdown);
  };

  useEffect(() => {
    if (!editor || editor.isDestroyed || !isReady || mode !== 'md') {
      prevStreamingRef.current = streaming;
      return;
    }

    const mdValue = typeof value === 'string' ? value : '';
    latestValueRef.current = mdValue;

    const wasStreaming = prevStreamingRef.current;
    prevStreamingRef.current = streaming;

    if (streaming) {
      const now = Date.now();
      const elapsed = now - lastExecAtRef.current;

      if (elapsed >= throttleMs) {
        if (timerRef.current !== undefined) {
          window.clearTimeout(timerRef.current);
          timerRef.current = undefined;
        }
        lastExecAtRef.current = now;
        applyPatch(mdValue, true);
      } else if (timerRef.current === undefined) {
        timerRef.current = window.setTimeout(
          () => {
            timerRef.current = undefined;
            lastExecAtRef.current = Date.now();
            applyPatch(latestValueRef.current, true);
          },
          Math.max(0, throttleMs - elapsed)
        );
      }
      return;
    }

    if (wasStreaming) {
      if (timerRef.current !== undefined) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
      lastExecAtRef.current = 0;
      applyPatch(mdValue, false);
      resetEditorHistoryKeepDoc(editor);
      editor.setEditable(Boolean(editable));
    }
  }, [editor, value, mode, streaming, editable, isReady, throttleMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
    };
  }, []);
}
