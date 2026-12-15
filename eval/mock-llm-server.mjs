import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createViteServer } from 'vitest/node';

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

export function startMockLlmServer(port = 8787) {
  const server = createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type, authorization',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    if (req.url === '/v1/models' && req.method === 'GET') {
      sendJson(res, 200, {
        object: 'list',
        data: [
          { id: 'mock-agent-4b', object: 'model', owned_by: 'privacy-agent-mock' },
          { id: 'qwen-2.5-7b-mock', object: 'model', owned_by: 'privacy-agent-mock' },
        ],
      });
      return;
    }

    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsed;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          sendJson(res, 400, { error: { message: 'Invalid JSON request body' } });
          return;
        }
        const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
        const lastUser = String(messages[messages.length - 1]?.content ?? '');

        let actionReply = '{"type":"done","result":"finished","reason":"mock completion"}';
        if (lastUser.includes('Click the "Continue"')) {
          actionReply = '{"type":"click","target":"e2","reason":"Clicked Continue button"}';
        } else if (lastUser.includes('Search box')) {
          actionReply = '{"type":"type","target":"e1","text":"laptop","reason":"Typed query"}';
        }

        sendJson(
          res,
          200,
          {
            id: 'chatcmpl-mock-1',
            object: 'chat.completion',
            model: parsed.model || 'mock-agent-4b',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: actionReply },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 48, completion_tokens: 18, total_tokens: 66 },
          },
          {
            'x-ratelimit-limit-requests': '60',
            'x-ratelimit-remaining-requests': '59',
            'x-ratelimit-limit-tokens': '100000',
            'x-ratelimit-remaining-tokens': '99934',
          },
        );
      });
      return;
    }

    sendJson(res, 404, { error: { message: `Unhandled mock endpoint: ${req.method} ${req.url}` } });
  });

  return new Promise((resolvePromise) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolvePromise({
        server,
        baseUrl: `http://127.0.0.1:${boundPort}/v1`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function runSelfTest() {
  const evalDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = resolve(evalDir, '..');
  const vite = await createViteServer({
    root: rootDir,
    configFile: resolve(rootDir, 'vitest.config.ts'),
    logLevel: 'silent',
    server: { middlewareMode: true },
  });

  const handle = await startMockLlmServer(0);
  try {
    const core = await vite.ssrLoadModule('/packages/core/src/index.ts');
    const recorder = new core.CassetteRecorder();
    const adapter = new core.OpenAICompatibleAdapter({
      fetchImpl: core.createRecordingFetch(globalThis.fetch, recorder, ['mock-secret-canary']),
    });
    const provider = core.ProviderConfigSchema.parse({
      id: 'mock-http-server',
      name: 'Local Mock HTTP LLM',
      presetId: 'custom',
      baseUrl: handle.baseUrl,
      apiKey: 'mock-secret-canary',
      model: 'mock-agent-4b',
      capabilities: { jsonMode: true, toolCalls: false, vision: false, maxContext: 8192 },
      limits: {},
      enabled: true,
      priority: 0,
    });

    const models = await adapter.listModels(provider);
    const evalRes = await core.runProviderModelEval(adapter, provider);
    const cassettes = recorder.getAll();
    const leakInCassettes = JSON.stringify(cassettes).includes('mock-secret-canary');

    const replayer = new core.CassetteReplayer(cassettes);
    const replayAdapter = new core.OpenAICompatibleAdapter({
      fetchImpl: core.createReplayFetch(replayer),
    });
    const replayEval = await core.runProviderModelEval(replayAdapter, provider);

    console.log(
      `Mock LLM HTTP server (${handle.baseUrl}): models=${models.models.length}, eval=${evalRes.passedCount}/${evalRes.total}, replay=${replayEval.passedCount}/${replayEval.total}, cassetteKeyLeak=${leakInCassettes}`,
    );

    if (
      !models.ok ||
      evalRes.passedCount !== 3 ||
      replayEval.passedCount !== 3 ||
      leakInCassettes
    ) {
      process.exitCode = 1;
    }
  } finally {
    await handle.close();
    await vite.close();
  }
}

const args = process.argv.slice(2);
if (args.includes('--self-test')) {
  await runSelfTest();
} else {
  const handle = await startMockLlmServer(8787);
  console.log(`Mock OpenAI LLM server listening at ${handle.baseUrl}`);
  console.log('Press Ctrl+C to stop.');
}
