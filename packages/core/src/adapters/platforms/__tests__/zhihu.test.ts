import { describe, expect, it, vi } from 'vitest'
import type { RuntimeInterface } from '../../../runtime/interface'
import type { Article } from '../../../types'
import { ZhihuAdapter } from '../zhihu.ts'

const article: Article = {
  title: 'Existing draft update',
  markdown: 'Body',
  html: '<p>Body</p>',
}

type FetchCall = { url: string; options?: RequestInit }

function createRuntime(fetchImpl: RuntimeInterface['fetch']): RuntimeInterface {
  return {
    type: 'extension',
    fetch: fetchImpl,
    headerRules: {
      add: vi.fn().mockResolvedValue('rule-1'),
      remove: vi.fn().mockResolvedValue(undefined),
      clear: vi.fn().mockResolvedValue(undefined),
    },
  } as unknown as RuntimeInterface
}

describe('ZhihuAdapter draft updates', () => {
  it('patches an existing draft without creating a new draft', async () => {
    const calls: FetchCall[] = []
    const fetchImpl: RuntimeInterface['fetch'] = async (url, options) => {
      calls.push({ url: String(url), options })
      return new Response(null, { status: 204 })
    }
    const adapter = new ZhihuAdapter()
    await adapter.init(createRuntime(fetchImpl))

    const result = await adapter.update('123456', article)

    expect(result.success).toBe(true)
    expect(result.postId).toBe('123456')
    expect(result.postUrl).toBe('https://zhuanlan.zhihu.com/p/123456/edit')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://zhuanlan.zhihu.com/api/articles/123456/draft')
    expect(calls[0].options?.method).toBe('PATCH')
    expect(JSON.parse(calls[0].options?.body as string)).toEqual({
      title: article.title,
      content: article.html,
    })
  })

  it('transforms Zhihu formulas and tables without touching code blocks', async () => {
    const calls: FetchCall[] = []
    const fetchImpl: RuntimeInterface['fetch'] = async (url, options) => {
      calls.push({ url: String(url), options })
      return new Response(null, { status: 204 })
    }
    const adapter = new ZhihuAdapter()
    await adapter.init(createRuntime(fetchImpl))

    await adapter.update('123456', {
      title: 'Rich content',
      markdown: '',
      html: [
        '<p>Inline $x^2 + y^2$ formula.</p>',
        '<p>$$E = mc^2$$</p>',
        '<pre><code>$not_a_formula$</code></pre>',
        '<p>Inline code <code>$PATH$</code> is not a formula.</p>',
        '<p>Price range $5 to $10 remains text.</p>',
        '<p>Escaped \\$not_math\\$ remains text.</p>',
        '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>B</td></tr></tbody></table>',
      ].join(''),
    })

    const payload = JSON.parse(calls[0].options?.body as string)
    expect(payload.content).toContain('eeimg="1"')
    expect(payload.content).toContain('eeimg="2"')
    expect(payload.content).toContain('//www.zhihu.com/equation?tex=x%5E2%20%2B%20y%5E2')
    expect(payload.content).toContain('//www.zhihu.com/equation?tex=E%20%3D%20mc%5E2')
    expect(payload.content).toContain('<pre><code>$not_a_formula$</code></pre>')
    expect(payload.content).toContain('<code>$PATH$</code>')
    expect(payload.content).toContain('Price range $5 to $10 remains text.')
    expect(payload.content).toContain('Escaped \\$not_math\\$ remains text.')
    expect(payload.content.match(/eeimg=/g)).toHaveLength(2)
    expect(payload.content).toContain('data-draft-type="table"')
    expect(payload.content).not.toContain('<figure><img eeimg=')
  })

  it('rejects an invalid draft ID before making a request', async () => {
    const calls: FetchCall[] = []
    const fetchImpl: RuntimeInterface['fetch'] = async (url, options) => {
      calls.push({ url: String(url), options })
      return new Response(null, { status: 204 })
    }
    const adapter = new ZhihuAdapter()
    await adapter.init(createRuntime(fetchImpl))

    const result = await adapter.update('../unexpected', article)

    expect(result.success).toBe(false)
    expect(result.error).toBe('无效的知乎草稿 ID')
    expect(calls).toHaveLength(0)
  })

  it('preserves create-then-patch behavior for new drafts', async () => {
    const calls: FetchCall[] = []
    const fetchImpl: RuntimeInterface['fetch'] = async (url, options) => {
      const requestUrl = String(url)
      calls.push({ url: requestUrl, options })
      if (requestUrl.endsWith('/api/articles/drafts')) {
        return new Response(JSON.stringify({ id: '654321' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(null, { status: 204 })
    }
    const adapter = new ZhihuAdapter()
    await adapter.init(createRuntime(fetchImpl))

    const result = await adapter.publish(article)

    expect(result.success).toBe(true)
    expect(result.postId).toBe('654321')
    expect(calls).toHaveLength(2)
    expect(calls[0].options?.method).toBe('POST')
    expect(calls[1].url).toBe('https://zhuanlan.zhihu.com/api/articles/654321/draft')
    expect(calls[1].options?.method).toBe('PATCH')
  })
})
