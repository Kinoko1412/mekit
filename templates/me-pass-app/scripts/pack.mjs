// Zips dist/ for upload to the ME Pass Open Platform.
import AdmZip from 'adm-zip'
import { mkdirSync, statSync } from 'node:fs'
mkdirSync('release', { recursive: true })
const z = new AdmZip()
z.addLocalFolder('dist')
z.writeZip('release/app.zip')
console.log('release/app.zip', statSync('release/app.zip').size, 'bytes — upload this in the ME Pass Open Platform console')
