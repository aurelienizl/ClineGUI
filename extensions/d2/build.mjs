import { release } from '../internal/release.mjs'

const version = '0.12.1'
const root = 'd2-v' + version

export const { build, preload } = release(
  'd2lang/d2',
  version,
  {
    linux: [
      root + '-linux-amd64.tar.gz',
      'a8f0d81ba6f9899ea077abdb50e8dde210de012c0f9234ae1d1aee15e6165bfe',
      root,
    ],
    windows: [
      root + '-windows-amd64.tar.gz',
      'efbb7655669bc5b21193fdf3053a3e5196595362d9a81d5e3d90e6b97c726ad9',
      root,
    ],
  },
  { bin: 'bin', notices: ['LICENSE.txt', 'THIRD_PARTY_NOTICES.txt'] },
)
