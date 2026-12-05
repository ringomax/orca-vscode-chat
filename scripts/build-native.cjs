const { build } = require('esbuild')
const { resolve } = require('node:path')

const adapters = {
  '@/store': 'desktop-context.ts',
  '@/components/agent/icons/agent-type-icon': 'agent-type-icon.tsx',
  '@/store/index': 'desktop-context.ts',
  '@/i18n/i18n': 'translate.ts',
  '@/i18n/use-translate': 'translate.ts'
}

build({
  entryPoints: ['media/chat.js'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  minify: true,
  metafile: true,
  logOverride: { 'empty-import-meta': 'silent' },
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: { '@': resolve('vendor/native-chat/src/renderer/src'), 'portable-clipboard': resolve('media/native/clipboard.ts') },
  loader: { '.svg': 'dataurl', '.webp': 'dataurl', '.png': 'dataurl' },
  outfile: 'dist/chat.js',
  plugins: [{
    name: 'vs-code-native-chat-adapter',
    setup(bundle) {
      bundle.onResolve({ filter: /^@\// }, ({ path }) =>
        adapters[path] ? { path: resolve('media/native', adapters[path]) } : undefined
      )
      bundle.onResolve({ filter: /\.\.\/i18n\/i18n$/ }, () =>
        ({ path: resolve('media/native/translate.ts') })
      )
      bundle.onResolve({ filter: /\/bots\/BotAvatar$/ }, () =>
        ({ path: resolve('media/native/agent-type-icon.tsx') })
      )
      bundle.onResolve({ filter: /native-chat-draft-attachment-staging$/ }, () =>
        ({ path: resolve('media/native/unstaged-drafts.ts') })
      )
      bundle.onResolve({ filter: /(?:native-chat-visual-markdown-extension|use-native-chat-file-link-existence|NativeChatMarkdownImage|NativeChatDeferredMarkdownImage|NativeChatLinkPeek|NativeChatHtmlPreview|NativeChatHighlightedCode|CommentMermaidBlock|code-fence-language-label)$/ }, () =>
        ({ path: resolve('media/native/markdown-capabilities.tsx') })
      )
      bundle.onResolve({ filter: /NativeChatTextAttachments$/ }, () =>
        ({ path: resolve('media/native/text-attachments.tsx') })
      )
    }
  }]
}).then(({ metafile }) => {
  require('node:fs').writeFileSync('dist/native-renderer-graph.json', JSON.stringify(metafile, null, 2))
}).catch(() => { process.exitCode = 1 })
