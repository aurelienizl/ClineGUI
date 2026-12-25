import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

// A test can stage a sequence of tool calls and streams. Follow-up requests after a
// tool result get a normal answer without relying on global request numbers.
export async function startModelServer(t) {
  const requests = []
  const headers = []
  const models = []
  const proxied = []
  let modelFailures = 0
  let failure
  const replies = []
  const server = createServer(async (req, res) => {
    if (req.url === '/proxy.pac') {
      res.setHeader('content-type', 'application/x-ns-proxy-autoconfig')
      res.end(
        'function FindProxyForURL(url, host) { return host === "model.invalid" ? "PROXY 127.0.0.1:' +
          server.address().port +
          '" : "DIRECT" }',
      )
      return
    }
    if (req.url.startsWith('http://model.invalid/')) {
      proxied.push(req.url)
      req.url = new URL(req.url).pathname
    }
    if (req.url === '/redirect/models') {
      res.writeHead(307, { location: '/forwarded' })
      return res.end()
    }
    if (req.url === '/mcp') return mcp(req, res)
    if (req.method === 'GET') {
      models.push(req.headers)
      if (
        req.url !== '/v1/models' ||
        req.headers['x-tenant'] !== 'alpha-private' ||
        (req.headers.host !== 'model.invalid' && req.headers.authorization !== 'Bearer dummy')
      ) {
        res.writeHead(401)
        res.end()
        return
      }
      if (modelFailures > 0) {
        modelFailures--
        res.writeHead(503, { 'Retry-After': '0.4' })
        res.end()
        return
      }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'test' }, { id: 'test' }, { id: 'other' }] }))
      return
    }

    let body = ''
    for await (const data of req) body += data
    requests.push(JSON.parse(body))
    headers.push(req.headers)
    if (failure?.remaining > 0) {
      failure.remaining--
      if (!failure.status) return res.destroy()
      res.writeHead(failure.status, {
        'Content-Type': 'application/json',
        'Retry-After': String(failure.delay),
      })
      res.end(
        JSON.stringify({
          error: { message: failure.message, type: 'api_error', metadata: failure.metadata },
        }),
      )
      return
    }
    const { parts, interval, finish, interrupt } = replies.shift() ?? {
      parts: [{ content: 'Hello ' }, { content: 'developer' }],
      finish: 'stop',
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    if (req.url === '/v1/responses') {
      const emit = (type, fields) =>
        res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n')
      const call = parts[0]?.tool_calls?.[0]
      const msg = call
        ? {
            type: 'function_call',
            id: 'fc_fixture',
            status: 'completed',
            call_id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          }
        : {
            type: 'message',
            id: 'msg_fixture',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'Responses ready', annotations: [] }],
          }
      emit('response.created', {
        response: {
          id: 'resp_fixture',
          model: 'test',
          created_at: 1,
          status: 'in_progress',
          output: [],
        },
      })
      emit('response.output_item.added', {
        output_index: 0,
        item: call ? { ...msg, arguments: '' } : { ...msg, content: [] },
      })
      if (call)
        emit('response.function_call_arguments.delta', {
          item_id: msg.id,
          output_index: 0,
          delta: msg.arguments,
        })
      else
        emit('response.output_text.delta', {
          item_id: msg.id,
          output_index: 0,
          content_index: 0,
          delta: 'Responses ready',
        })
      emit('response.output_item.done', { output_index: 0, item: msg })
      emit('response.completed', {
        response: {
          id: 'resp_fixture',
          model: 'test',
          created_at: 1,
          status: 'completed',
          output: [msg],
          usage: { input_tokens: 50, output_tokens: 2, total_tokens: 52 },
        },
      })
      return res.end()
    }
    for (const delta of [...parts, null]) {
      if (res.destroyed) return
      if (interrupt && !delta) {
        res.write(': heartbeat\n\n')
        await delay(120)
        return res.destroy()
      }
      if (interval) await delay(interval)
      const chunk = {
        id: 'c',
        model: 'test',
        object: 'chat.completion.chunk',
        usage: delta
          ? undefined
          : {
              prompt_tokens: 1600,
              completion_tokens: 102,
              total_tokens: 1702,
              prompt_tokens_details: { cached_tokens: 100 },
              completion_tokens_details: { reasoning_tokens: 20 },
            },
        created: 1,
        choices: [{ index: 0, delta: delta ?? {}, finish_reason: delta ? null : finish }],
      }
      res.write('data: ' + JSON.stringify(chunk) + '\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  server.on('connect', (req, socket) => {
    proxied.push(req.url)
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/v1',
    requests,
    headers,
    models,
    proxied,
    failDiscovery(count) {
      modelFailures = count
    },
    fail(
      status,
      remaining,
      delay = 0.25,
      message = 'The service is temporarily unavailable.',
      metadata,
    ) {
      // Chromium can retry a stale keep-alive socket internally. Drop a fresh request here.
      if (!status) server.closeIdleConnections()
      failure = { status, remaining, delay, message, metadata }
    },
    tool(name, ...inputs) {
      const calls = inputs.map((input, index) => ({
        index,
        id: 'call_' + (requests.length + replies.length) + '_' + index,
        type: 'function',
        function: { name, arguments: JSON.stringify(input) },
      }))
      replies.push({ parts: [{ tool_calls: calls }], finish: 'tool_calls' })
    },
    interrupt(content) {
      replies.push({ parts: content ? [{ content }] : [], interrupt: true })
    },
    stream(chunks, interval) {
      replies.push({ parts: chunks.map((content) => ({ content })), interval, finish: 'stop' })
    },
  }
}

async function mcp(req, res) {
  if (req.method !== 'POST' || req.headers['x-fixture'] !== 'mcp-private') {
    res.writeHead(req.method === 'POST' ? 401 : 405)
    return res.end()
  }
  let body = ''
  for await (const data of req) body += data
  const { id, method, params } = JSON.parse(body)
  if (id == null) {
    res.writeHead(202)
    return res.end()
  }
  let result
  if (method === 'initialize')
    result = {
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'example', version: '1' },
    }
  if (method === 'tools/list')
    result = {
      tools: [
        {
          name: 'lookup',
          description: 'Look up the current build.',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    }
  if (method === 'tools/call' && params.name === 'lookup')
    result = { content: [{ type: 'text', text: 'fixture-build-92' }] }
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      jsonrpc: '2.0',
      id,
      result,
      error: result ? undefined : { code: -32601, message: 'Unknown method' },
    }),
  )
}
