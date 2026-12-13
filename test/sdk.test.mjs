import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { Agent } from '@cline/sdk'

test('Cline streams a response from a local OpenAI-compatible server', { timeout: 15000 }, async (t) => {
  let request
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    request = { path: req.url, auth: req.headers.authorization, body: JSON.parse(body) }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const [delta, finish_reason] of [
      [{ role: 'assistant', content: 'ready' }, null],
      [{}, 'stop'],
    ]) {
      const data = {
        id: 'test',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'local',
        choices: [{ index: 0, delta, finish_reason }],
      }
      res.write('data: ' + JSON.stringify(data) + '\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const agent = new Agent({
    providerId: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
    apiKey: 'dummy-key',
    modelId: 'local',
    maxIterations: 1,
  })
  const result = await agent.run('Reply with ready')
  assert.equal(request?.path, '/v1/chat/completions')
  assert.equal(request.auth, 'Bearer dummy-key')
  assert.equal(request.body.model, 'local')
  assert.equal(result.outputText, 'ready')
})
