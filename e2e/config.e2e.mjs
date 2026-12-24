import test from 'ava'

import { NacosConfigClient } from '../index.js'
import { GROUP, clientOptions, md5, uniqueName, waitFor } from './helpers.mjs'

const client = new NacosConfigClient(clientOptions())

async function waitForContent(configClient, dataId, content) {
  return waitFor(async () => {
    try {
      const value = await configClient.getConfig(dataId, GROUP)
      return value === content ? value : undefined
    } catch {
      return undefined
    }
  }, `config ${dataId} with content '${content}' to become readable`)
}

// Nacos standalone (Derby) times out on concurrent config writes, so these run serially.
test.serial('publish, read back, remove a config', async (t) => {
  const dataId = uniqueName('config-roundtrip')
  const content = `content: ${Date.now()}`

  try {
    t.true(await client.publishConfig(dataId, GROUP, content))

    t.is(await waitForContent(client, dataId, content), content)

    // A fresh client reads through to the server instead of client's cache.
    const reader = new NacosConfigClient(clientOptions())
    const resp = await waitFor(async () => {
      try {
        const response = await reader.getConfigResp(dataId, GROUP)
        return response.md5 === md5(content) ? response : undefined
      } catch {
        return undefined
      }
    }, `config ${dataId} metadata to become consistent`)
    t.is(resp.dataId, dataId)
    t.is(resp.group, GROUP)
    t.is(resp.content, content)
    t.is(resp.md5, md5(content))
    t.truthy(resp.contentType)
  } finally {
    await client.removeConfig(dataId, GROUP).catch(() => {})
  }

  // A fresh client has no local cache, so this checks the state on the server.
  const verifier = new NacosConfigClient(clientOptions())
  let notFoundError
  await waitFor(async () => {
    try {
      await verifier.getConfig(dataId, GROUP)
      return false
    } catch (err) {
      notFoundError = err
      return true
    }
  }, `removed config ${dataId} to be gone from the server`)
  t.regex(notFoundError.message, /not found|not exist/i)
})

test.serial('config listener receives the pushed update', async (t) => {
  const dataId = uniqueName('config-listener')
  const initial = 'initial-value'
  const updated = `updated-value-${Date.now()}`
  const pushes = []
  let listenerErrors = 0

  try {
    await client.publishConfig(dataId, GROUP, initial)
    await waitForContent(client, dataId, initial)

    await client.addListener(dataId, GROUP, (err, resp) => {
      if (err) {
        listenerErrors += 1
        return
      }
      pushes.push(resp)
    })

    await client.publishConfig(dataId, GROUP, updated)

    const pushed = await waitFor(
      () => pushes.find((resp) => resp.content === updated),
      `config push for ${dataId}`,
    )
    t.is(pushed.dataId, dataId)
    t.is(pushed.md5, md5(updated))
    t.is(listenerErrors, 0)
  } finally {
    await client.removeConfig(dataId, GROUP).catch(() => {})
  }
})

test.serial('namespace "public" is an alias of the default public namespace', async (t) => {
  const dataId = uniqueName('config-public-ns')
  const content = `public-ns: ${Date.now()}`
  const publicClient = new NacosConfigClient(clientOptions({ namespace: 'public' }))
  const defaultClient = new NacosConfigClient(clientOptions({ namespace: '' }))

  try {
    t.true(await publicClient.publishConfig(dataId, GROUP, content))
    t.is(await waitForContent(defaultClient, dataId, content), content)
  } finally {
    await publicClient.removeConfig(dataId, GROUP).catch(() => {})
  }
})
