/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/sendAgain.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText
const loaded = { exports: {} }
new Function('exports', 'module', output)(loaded.exports, loaded)
const { sendAgain } = loaded.exports

const lost = () => new TypeError('Network request failed')

test('a dropped connection sends the same message again and stops once it is answered', async () => {
  const waits = []
  let tries = 0
  const result = await sendAgain(async () => { tries += 1; if (tries < 3) throw lost(); return 'sent' }, async (ms) => { waits.push(ms) })
  assert.equal(result, 'sent')
  assert.equal(tries, 3)
  assert.deepEqual(waits, [700, 2500])
})

test('it gives up after three tries, and never repeats what the server refused', async () => {
  let tries = 0
  await assert.rejects(sendAgain(async () => { tries += 1; throw lost() }, async () => {}), /Network request failed/)
  assert.equal(tries, 3)
  tries = 0
  await assert.rejects(sendAgain(async () => { tries += 1; throw new Error('You need a plan') }, async () => {}), /need a plan/)
  assert.equal(tries, 1)
})
