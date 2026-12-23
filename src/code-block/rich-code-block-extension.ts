import { textblockTypeInputRule } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { RichCodeBlockNodeView } from './RichCodeBlockNodeView';
import { parseStreamingLanguage } from './code-block-renderer-context';

const richBacktickInputRegex = /^```([a-zA-Z0-9_-]+)?[\s\n]$/;
const richTildeInputRegex = /^~~~([a-zA-Z0-9_-]+)?[\s\n]$/;

/**
 * 富视图代码块扩展：继承 CodeBlockLowlight（保持 name = 'codeBlock'），
 * 100% 兼容 tiptap-markdown 双向序列化与 lowlight 默认语法高亮。
 */
export const RichCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(RichCodeBlockNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target;
        if (target instanceof Element && target.closest('[data-rich-code-preview="true"]')) {
          return true;
        }
        return false;
      }
    });
  },

  addInputRules() {
    return [
      textblockTypeInputRule({
        find: richBacktickInputRegex,
        type: this.type,
        getAttributes: match => ({
          language: match[1] || null
        })
      }),
      textblockTypeInputRule({
        find: richTildeInputRegex,
        type: this.type,
        getAttributes: match => ({
          language: match[1] || null
        })
      })
    ];
  },

  addStorage() {
    return {
      ...this.parent?.(),
      markdown: {
        serialize(state: any, node: any) {
          const { language } = parseStreamingLanguage(node.attrs?.language);
          state.write(`\`\`\`${language}\n`);
          state.text(node.textContent, false);
          state.ensureNewLine();
          state.write('```');
          state.closeBlock(node);
        },
        parse: {
          setup(this: { options?: { languageClassPrefix?: string } }, markdownit: any) {
            markdownit.set({
              langPrefix: this.options?.languageClassPrefix ?? 'language-'
            });
          },
          updateDOM(element: HTMLElement) {
            element.innerHTML = element.innerHTML.replace(/\n<\/code><\/pre>/g, '</code></pre>');
          }
        }
      }
    };
  }
});
