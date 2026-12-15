import { StreamLanguage } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { markdown } from '@codemirror/lang-markdown'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { json } from '@codemirror/lang-json'
import { yaml } from '@codemirror/lang-yaml'
import { c, cpp, csharp, java, kotlin } from '@codemirror/legacy-modes/mode/clike'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { go } from '@codemirror/legacy-modes/mode/go'
import { rust } from '@codemirror/legacy-modes/mode/rust'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { standardSQL } from '@codemirror/legacy-modes/mode/sql'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { cmake } from '@codemirror/legacy-modes/mode/cmake'

// This module loads with the editor, outside the initial chat bundle.
type Mode = { name: string; pattern: RegExp; extension: () => Extension }
const stream = StreamLanguage.define
export const languages: Mode[] = [
  { name: 'C', pattern: /\.c$/, extension: () => stream(c) },
  { name: 'C++', pattern: /\.(cpp|cxx|cc|h|hh|hpp|hxx)$/, extension: () => stream(cpp) },
  { name: 'C#', pattern: /\.cs$/, extension: () => stream(csharp) },
  { name: 'CMake', pattern: /(cmakelists\.txt|\.cmake)$/, extension: () => stream(cmake) },
  { name: 'CSS', pattern: /\.(css|scss|less)$/, extension: css },
  {
    name: 'Dockerfile',
    pattern: /(^|[/\\])(dockerfile|containerfile)(\..*)?$/,
    extension: () => stream(dockerFile),
  },
  { name: 'Go', pattern: /\.go$/, extension: () => stream(go) },
  { name: 'HTML', pattern: /\.(html?|svg|xml|vue|svelte)$/, extension: html },
  { name: 'INI', pattern: /\.(ini|properties|conf|cfg|env)$/, extension: () => stream(properties) },
  { name: 'Java', pattern: /\.java$/, extension: () => stream(java) },
  { name: 'JavaScript', pattern: /\.[mc]?js$/, extension: javascript },
  { name: 'JSX', pattern: /\.jsx$/, extension: () => javascript({ jsx: true }) },
  { name: 'JSON', pattern: /\.json[l]?$/, extension: json },
  { name: 'Kotlin', pattern: /\.kts?$/, extension: () => stream(kotlin) },
  { name: 'Markdown', pattern: /\.(md|markdown|mdx)$/, extension: markdown },
  { name: 'PowerShell', pattern: /\.(ps1|psm1|psd1)$/, extension: () => stream(powerShell) },
  { name: 'Python', pattern: /\.(py|pyw|pyi)$/, extension: python },
  { name: 'Ruby', pattern: /\.rb$/, extension: () => stream(ruby) },
  { name: 'Rust', pattern: /\.rs$/, extension: () => stream(rust) },
  { name: 'Shell', pattern: /\.(sh|bash|zsh|bashrc|zshrc)$/, extension: () => stream(shell) },
  { name: 'SQL', pattern: /\.sql$/, extension: () => stream(standardSQL) },
  { name: 'TOML', pattern: /\.toml$/, extension: () => stream(toml) },
  { name: 'TypeScript', pattern: /\.[cm]?ts$/, extension: () => javascript({ typescript: true }) },
  { name: 'TSX', pattern: /\.tsx$/, extension: () => javascript({ typescript: true, jsx: true }) },
  { name: 'YAML', pattern: /\.ya?ml$/, extension: yaml },
]
export function detectLanguage(path: string) {
  return languages.find((l) => l.pattern.test(path.toLowerCase()))?.name ?? 'Plain text'
}
export function languageExtension(name: string) {
  return languages.find((l) => l.name === name)?.extension() ?? []
}
