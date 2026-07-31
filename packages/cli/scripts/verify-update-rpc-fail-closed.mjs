#!/usr/bin/env node

import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const requireFromMcp = createRequire(new URL('../../mcp-server/package.json', import.meta.url))
const { WebSocket } = requireFromMcp('ws')
const cli = new URL('../dist/index.js', import.meta.url).pathname

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function connect(url) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return await new Promise((resolve, reject) => {
        const socket = new WebSocket(url)
        socket.once('open', () => resolve(socket))
        socket.once('error', reject)
      })
    } catch {
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  throw new Error('CLI bridge did not accept a connection')
}

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'wechatsync-update-rpc-'))
const article = path.join(tempDir, 'article.md')
await writeFile(article, '# Fail-closed update probe\n\nNo network write.\n')
const port = await freePort()
const postId = '123456789'
const token = 'offline-probe-token'
const child = spawn(process.execPath, [cli, 'sync', article, '--platforms', 'zhihu', '--post-id', postId], {
  env: {
    ...process.env,
    SYNC_WS_PORT: String(port),
    SYNC_BIND_HOST: '127.0.0.1',
    WECHATSYNC_TOKEN: token,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let output = ''
child.stdout.on('data', chunk => { output += chunk })
child.stderr.on('data', chunk => { output += chunk })

try {
  const socket = await connect(`ws://127.0.0.1:${port}`)
  const request = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No RPC request received')), 10000)
    socket.once('message', data => {
      clearTimeout(timer)
      resolve(JSON.parse(data.toString()))
    })
  })

  if (request.method !== 'updateArticle') {
    throw new Error(`Expected updateArticle, received ${request.method}`)
  }
  if (request.params?.postId !== postId) {
    throw new Error('postId was not preserved')
  }

  socket.send(JSON.stringify({
    id: request.id,
    error: { code: -1, message: 'intentional offline rejection' },
  }))
  socket.close()

  const exitCode = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error('CLI did not exit after the rejected update'))
    }, 10000)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })

  if (output.includes("'syncArticle'") || output.includes('创建草稿')) {
    throw new Error('Update path fell back to draft creation')
  }
  if (exitCode === 0) {
    throw new Error('Rejected update returned a successful process exit code')
  }
  console.log(JSON.stringify({
    method: request.method,
    postIdPreserved: true,
    publishFallbackObserved: false,
    failureExitCode: exitCode,
  }))
} finally {
  if (!child.killed && child.exitCode === null) child.kill('SIGTERM')
  await rm(tempDir, { recursive: true, force: true })
}
