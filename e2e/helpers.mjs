import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export const SERVER_ADDR = process.env.NACOS_SERVER_ADDR || '127.0.0.1:8848'
export const NAMESPACE = process.env.NACOS_NAMESPACE ?? ''
export const GROUP = process.env.NACOS_E2E_GROUP || 'DEFAULT_GROUP'
export const WAIT_TIMEOUT_MS = parseTimeout(process.env.NACOS_E2E_TIMEOUT_MS)

function parseTimeout(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 20000
}

export function clientOptions(overrides = {}) {
  return { serverAddr: SERVER_ADDR, namespace: NAMESPACE, ...overrides }
}

const runId = randomUUID().slice(0, 8)
let counter = 0

export function uniqueName(prefix) {
  counter += 1
  return `e2e-${prefix}-${runId}-${counter}`
}

export function md5(content) {
  return createHash('md5').update(content).digest('hex')
}

export async function waitFor(predicate, description) {
  const deadline = Date.now() + WAIT_TIMEOUT_MS
  for (;;) {
    const result = await predicate()
    if (result) {
      return result
    }
    if (Date.now() > deadline) {
      throw new Error(
        `timed out after ${WAIT_TIMEOUT_MS}ms waiting for ${description} ` +
          `(server ${SERVER_ADDR}, namespace '${NAMESPACE}')`,
      )
    }
    await delay(100)
  }
}
