// @cline/core 0.2.2 imports the default export removed in simple-git 4.
// Keep the patched Git dependency until Cline ships its own upgrade.
import { readFile, writeFile } from 'node:fs/promises'
const file = new URL('../node_modules/@cline/core/dist/index.js', import.meta.url)
const original = await readFile(file, 'utf8')
const legacy = 'import GE from"simple-git"'
const replacement = 'import{simpleGit as GE}from"simple-git"'
if (original.includes(legacy)) await writeFile(file, original.replace(legacy, replacement))
else if (!original.includes(replacement))
  throw Error('Recheck the simple-git compatibility patch for this Cline SDK.')
