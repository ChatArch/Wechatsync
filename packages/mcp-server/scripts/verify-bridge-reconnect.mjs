#!/usr/bin/env node

import net from 'node:net'
import { createRequire } from 'node:module'

const requireHere = createRequire(new URL('../package.json', import.meta.url))
const { WebSocket } = requireHere('ws')
const { ExtensionBridge } = await import(new URL('../dist/exports.js', import.meta.url))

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

function open(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.once('open', () => resolve(socket))
    socket.once('error', reject)
  })
}

const port = await freePort()
const bridge = new ExtensionBridge(port, { silent: true, host: '127.0.0.1' })
await bridge.start()
const first = await open(`ws://127.0.0.1:${port}`)
const second = await open(`ws://127.0.0.1:${port}`)
first.close()
await new Promise(resolve => setTimeout(resolve, 300))

if (!bridge.isConnected()) {
  throw new Error('Closing an old socket cleared the current extension connection')
}

second.close()
bridge.stop()
console.log(JSON.stringify({ replacementConnectionSurvived: true }))
