const express = require('express');
const request = require('supertest');
const ollamaProvider = require('../../src/services/ai/ollamaProvider');
const aiProviderService = require('../../src/services/ai/aiProviderService');
const aiController = require('../../src/controllers/aiController');

describe('ollamaProvider.streamChatWithOllama', () => {
  it('streams NDJSON deltas, filters <think> tags, and returns full reply', async () => {
    const chunks = [
      `${JSON.stringify({ model: 'qwen3:4b', message: { content: '<think>suy nghĩ nội bộ</think>Xin ' }, done: false })}\n`,
      `${JSON.stringify({ model: 'qwen3:4b', message: { content: 'chào sinh viên.' }, done: false })}\n`,
      `${JSON.stringify({ model: 'qwen3:4b', message: { content: '' }, done: true })}\n`,
    ];

    const encoder = new TextEncoder();
    let idx = 0;
    const mockBody = {
      getReader: () => ({
        read: async () => {
          if (idx >= chunks.length) return { done: true, value: undefined };
          const value = encoder.encode(chunks[idx++]);
          return { done: false, value };
        },
      }),
    };

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: mockBody,
    });

    const tokens = [];
    const result = await ollamaProvider.streamChatWithOllama({
      messages: [{ role: 'user', content: 'Chào trợ lý' }],
      model: 'qwen3:4b',
      fetchFn: mockFetch,
      skipPromptCache: true,
      skipQueue: true,
      onToken: (t) => tokens.push(t),
    });

    expect(tokens).toEqual(['Xin ', 'chào sinh viên.']);
    expect(result.reply).toBe('Xin chào sinh viên.');
    expect(result.provider).toBe('ollama');
    expect(result.model).toBe('qwen3:4b');
  });

  it('rejects with AbortError when external signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      ollamaProvider.streamChatWithOllama({
        messages: [{ role: 'user', content: 'Test abort' }],
        signal: controller.signal,
        skipPromptCache: true,
        skipQueue: true,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('aiController.regulationChatStream', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not abort when request body finishes reading and streams meta, token, and done SSE events', async () => {
    jest.spyOn(aiProviderService, 'answerAcademicChatStream').mockImplementation(async (_payload, opts) => {
      await new Promise((r) => setTimeout(r, 20));
      expect(opts.signal.aborted).toBe(false);
      opts.onMeta?.({ relatedRegulations: ['Quy chế ĐATN'], suggestedQuickQuestions: [], suggestedActions: [] });
      opts.onToken?.('Xin chào ');
      opts.onToken?.('bạn.');
      return {
        reply: 'Xin chào bạn.',
        role: 'STUDENT',
        provider: 'ollama',
        model: 'qwen2.5:3b',
        relatedRegulations: ['Quy chế ĐATN'],
        suggestedQuickQuestions: [],
        suggestedActions: [],
      };
    });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 999, role: 'STUDENT' };
      next();
    });
    app.post('/api/ai/regulation-chat/stream', aiController.regulationChatStream);

    const res = await request(app)
      .post('/api/ai/regulation-chat/stream')
      .send({ message: `Hạn nộp Đề cương ${Date.now()}?`, history: [] });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: meta');
    expect(res.text).toContain('event: token');
    expect(res.text).toContain('Xin chào ');
    expect(res.text).toContain('event: done');
  });
});

