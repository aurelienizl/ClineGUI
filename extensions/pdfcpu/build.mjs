import { release } from '../internal/release.mjs'

const version = '0.16.4'
const linux = 'pdfcpu_' + version + '_Linux_x86_64'
const windows = 'pdfcpu_' + version + '_Windows_x86_64'

export const { build, preload } = release('pdfcpu/pdfcpu', version, {
  linux: [linux + '.tar.xz', '3271fdd66f4ec32f5a6282f85630f83b92e98d4db7e407cc0f56d9b543f63ecd', linux],
  windows: [
    windows + '.zip',
    'faf6c51d6f54d96a8c1ad5beee02143460b8ae97bd9630cbab1a253adaa43558',
    windows,
  ],
})
