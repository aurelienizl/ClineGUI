import { release } from '../internal/release.mjs'

export const version = '0.15.1'
const linux = 'typst-x86_64-unknown-linux-musl'
const windows = 'typst-x86_64-pc-windows-msvc'

export const { build, preload } = release(
  'typst/typst',
  version,
  {
    linux: [
      linux + '.tar.xz',
      'a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c',
      linux,
    ],
    windows: [
      windows + '.zip',
      '19ce3551153c2fe7ee9fa2f95208310c8f4d3209fedb699e0333faf8913f6736',
      windows,
    ],
  },
  { notices: ['LICENSE', 'NOTICE'] },
)
