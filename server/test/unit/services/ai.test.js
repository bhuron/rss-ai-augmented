import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sortArticles, generateDigest } from '../../../src/services/ai.js';

const config = {
  provider: 'custom',
  apiKey: 'sk-test',
  baseUrl: 'https://api.example.com/v1/chat/completions',
  model: 'test-model',
  timeout: 5000
};

const articles = [
  { id: 1, title: 'First Article' },
  { id: 2, title: 'Second Article' },
  { id: 3, title: 'Third Article' }
];

function mockResponse(content) {
  global.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] })
  });
}

beforeEach(() => {
  global.fetch = vi.fn();
});

describe('sortArticles', () => {
  it('should sort articles on valid response', async () => {
    mockResponse(JSON.stringify({
      digest: 'A summary',
      categories: [{ name: 'Tech', description: 'Tech news', articleIds: [1, 2, 3] }],
      sortedIds: [3, 1, 2]
    }));

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toEqual([3, 1, 2]);
    expect(result.categories[0].name).toBe('Daily Digest');
  });

  it('should parse markdown-wrapped JSON', async () => {
    mockResponse('```json\n' + JSON.stringify({
      sortedIds: [2, 1, 3],
      categories: [{ name: 'Tech', articleIds: [2, 1, 3] }]
    }) + '\n```');

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toEqual([2, 1, 3]);
  });

  it('should parse JSON embedded in prose', async () => {
    mockResponse('Here is the result: ' + JSON.stringify({
      sortedIds: [1, 3, 2],
      categories: [{ name: 'Tech', articleIds: [1, 3, 2] }]
    }) + '. Hope that helps!');

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toEqual([1, 3, 2]);
  });

  it('should repair trailing commas', async () => {
    mockResponse('{"sortedIds":[2,1,3,],"categories":[],}');

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toEqual([2, 1, 3]);
  });

  it('should fall back to original order on invalid JSON', async () => {
    mockResponse('I could not process this request.');

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toEqual([1, 2, 3]);
    expect(result.categories[0].description).toContain('sorting failed');
  });

  it('should fall back to original order on empty content', async () => {
    mockResponse('');

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toEqual([1, 2, 3]);
    expect(result.categories[0].description).toContain('sorting failed');
  });

  it('should add missing articles back at the end', async () => {
    mockResponse(JSON.stringify({
      sortedIds: [1],
      categories: [{ name: 'Tech', articleIds: [1] }]
    }));

    const result = await sortArticles(config, articles);

    expect(result.articles.map(a => a.id)).toHaveLength(3);
    expect(result.articles.map(a => a.id)[0]).toBe(1);
  });
});

describe('generateDigest', () => {
  it('should reject with a timeout error when the request hangs', async () => {
    global.fetch = vi.fn((url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }));

    vi.useFakeTimers();

    const promise = generateDigest(config, [{ title: 'Title', content: 'Content' }]);
    vi.advanceTimersByTime(6000);

    await expect(promise).rejects.toThrow('timed out');

    vi.useRealTimers();
  });
});
