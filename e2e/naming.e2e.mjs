import test from 'ava'

import { NacosNamingClient } from '../index.js'
import { GROUP, clientOptions, uniqueName, waitFor } from './helpers.mjs'

const client = new NacosNamingClient(clientOptions())

function instance(ip, port, clusterName = 'DEFAULT') {
  return { ip, port, clusterName }
}

function contains(instances, expected) {
  return instances.some((i) => i.ip === expected.ip && i.port === expected.port)
}

test('register, discover and deregister an instance', async (t) => {
  const serviceName = uniqueName('naming-basic')
  const registered = instance('10.20.30.40', 18081)

  try {
    await client.registerInstance(serviceName, GROUP, registered)

    const all = await waitFor(
      async () => {
        const instances = await client.getAllInstances(serviceName, GROUP, undefined, false)
        return contains(instances, registered) ? instances : undefined
      },
      `instance of ${serviceName} to be registered`,
    )
    t.true(all.length >= 1)

    const selected = await waitFor(
      async () => {
        try {
          const instances = await client.selectInstances(serviceName, GROUP, undefined, false, true)
          return contains(instances, registered) ? instances : undefined
        } catch {
          return undefined
        }
      },
      `healthy instance of ${serviceName} to be visible`,
    )
    t.true(contains(selected, registered))

    const one = await waitFor(
      async () => {
        try {
          const healthy = await client.selectOneHealthyInstance(serviceName, GROUP, undefined, false)
          return healthy.ip === registered.ip && healthy.port === registered.port ? healthy : undefined
        } catch {
          return undefined
        }
      },
      `selectOneHealthyInstance to return the instance of ${serviceName}`,
    )
    t.is(one.ip, registered.ip)
    t.is(one.port, registered.port)
  } finally {
    await client.deregisterInstance(serviceName, GROUP, registered).catch(() => {})
  }

  const remaining = await waitFor(
    async () => {
      const instances = await client.getAllInstances(serviceName, GROUP, undefined, false)
      return contains(instances, registered) ? undefined : instances
    },
    `instance of ${serviceName} to be deregistered`,
  )
  t.false(contains(remaining, registered))
})

test('subscription receives the registered instance', async (t) => {
  const serviceName = uniqueName('naming-subscribe')
  const registered = instance('10.20.30.41', 18082)
  const pushes = []
  let listenerErrors = 0

  await client.subscribe(serviceName, GROUP, undefined, (err, instances) => {
    if (err) {
      listenerErrors += 1
      return
    }
    pushes.push(instances)
  })

  try {
    await client.registerInstance(serviceName, GROUP, registered)

    const pushed = await waitFor(
      () => pushes.find((instances) => contains(instances, registered)),
      `naming push containing the instance of ${serviceName}`,
    )
    t.true(contains(pushed, registered))
    t.is(listenerErrors, 0)
  } finally {
    await client.deregisterInstance(serviceName, GROUP, registered).catch(() => {})
  }
})

test('batch register instances', async (t) => {
  const serviceName = uniqueName('naming-batch')
  const registered = [instance('10.20.30.42', 18083), instance('10.20.30.43', 18084)]

  try {
    await client.batchRegisterInstance(serviceName, GROUP, registered)

    const all = await waitFor(
      async () => {
        const instances = await client.getAllInstances(serviceName, GROUP, undefined, false)
        return registered.every((expected) => contains(instances, expected)) ? instances : undefined
      },
      `all instances of ${serviceName} to be registered`,
    )
    for (const expected of registered) {
      t.true(contains(all, expected))
    }
  } finally {
    await Promise.allSettled(
      registered.map((registeredInstance) =>
        client.deregisterInstance(serviceName, GROUP, registeredInstance),
      ),
    )
  }
})

test('namespace "public" is an alias of the default public namespace', async (t) => {
  const serviceName = uniqueName('naming-public-ns')
  const registered = instance('10.20.30.44', 18085)
  const publicClient = new NacosNamingClient(clientOptions({ namespace: 'public' }))
  const defaultClient = new NacosNamingClient(clientOptions({ namespace: '' }))

  try {
    await publicClient.registerInstance(serviceName, GROUP, registered)

    const all = await waitFor(
      async () => {
        const instances = await defaultClient.getAllInstances(serviceName, GROUP, undefined, false)
        return contains(instances, registered) ? instances : undefined
      },
      `instance of ${serviceName} registered in namespace "public" to be visible in the default namespace`,
    )
    t.true(contains(all, registered))
  } finally {
    await publicClient.deregisterInstance(serviceName, GROUP, registered).catch(() => {})
  }
})
