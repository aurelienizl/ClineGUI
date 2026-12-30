import { release } from '../internal/release.mjs'

export const { build, preload } = release('mikefarah/yq', '4.55.1', {
  linux: ['yq_linux_amd64', '6e92be74575f4a03255b0aff9f7fcba37071a26c955387d4f62ca21ed4e190e9'],
  windows: ['yq_windows_amd64.exe', 'a9d709afb70d6ac5dc1a4e710560158c856b62041ca2759aa7fdb2b1f8929878'],
})
