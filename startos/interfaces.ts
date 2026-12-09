import { T } from '@start9labs/start-sdk'
import { storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import { sdk } from './sdk'
import {
  adminPort,
  nginxPort,
  rtcMediaHostId,
  rtcMediaInterfaceId,
  rtcMediaPorts,
} from './utils'

// Host ids (the sdk.MultiHost.of groups) — distinct from the interface ids
// exported on them. The `homeserver` interface lives on host `main`; the admin
// UI on host `admin`.
export const homeserverHostId = 'main'
export const homeserverInterfaceId = 'homeserver'
export const adminHostId = 'admin'
export const adminInterfaceId = 'admin'

export const matchingCallMediaPorts = (host: T.Host | null) =>
  rtcMediaPorts.filter(
    (port) => host?.bindings[port]?.net.assignedPort === port,
  )

const bindCallMediaPort = (effects: T.Effects, port: number) =>
  sdk.MultiHost.of(effects, rtcMediaHostId).bindPort(port, {
    protocol: null,
    preferredExternalPort: port,
    secure: { ssl: false },
    addSsl: null,
  })

const hasMatchingPort = (effects: T.Effects, port: number) =>
  sdk.host
    .getOwn(effects, rtcMediaHostId, (host) =>
      matchingCallMediaPorts(host).includes(port),
    )
    .once()

// Retrying preserves an existing matching binding and its address choices.
async function reserveCallMediaPort(effects: T.Effects) {
  const host = await sdk.host.getOwn(effects, rtcMediaHostId).once()
  const [reserved] = matchingCallMediaPorts(host)
  if (reserved !== undefined) return reserved

  const multi = sdk.MultiHost.of(effects, rtcMediaHostId)
  for (const port of rtcMediaPorts) {
    if (host?.bindings[port]) await multi.retirePort(port)
    await bindCallMediaPort(effects, port)
    if (await hasMatchingPort(effects, port)) return port
    await multi.retirePort(port)
  }
  return null
}

export const setInterfaces = sdk.setupOnInit(async (effects) => {
  const calls = await storeJson.read((s) => s.calls).const(effects)
  // The SDK rejects a retirement inside interface reconciliation.
  const port = calls ? await reserveCallMediaPort(effects) : null
  const publish = sdk.setupInterfaces(({ effects }) =>
    publishInterfaces(effects, port),
  )
  await publish(effects)
})

async function publishInterfaces(
  effects: T.Effects,
  callMediaPort: number | null,
) {
  // ** homeserver **
  const homeserverMulti = sdk.MultiHost.of(effects, homeserverHostId)
  const homeserverMultiOrigin = await homeserverMulti.bindPort(nginxPort, {
    protocol: 'http',
  })
  const homeserver = sdk.createInterface(effects, {
    name: i18n('Homeserver'),
    id: homeserverInterfaceId,
    description: i18n('Your Matrix homeserver instance'),
    type: 'api',
    masked: false,
    schemeOverride: null,
    username: null,
    path: '',
    query: {},
  })
  const homeserverReceipt = await homeserverMultiOrigin.export([homeserver])

  // ** admin UI **
  const adminMulti = sdk.MultiHost.of(effects, adminHostId)
  const adminMultiOrigin = await adminMulti.bindPort(adminPort, {
    protocol: 'http',
  })
  const admin = sdk.createInterface(effects, {
    name: i18n('Admin Dashboard'),
    id: adminInterfaceId,
    description: i18n('Your admin web dashboard of Synapse'),
    type: 'ui',
    masked: false,
    schemeOverride: null,
    username: null,
    path: '',
    query: {},
  })
  const adminReceipt = await adminMultiOrigin.export([admin])
  const receipts = [homeserverReceipt, adminReceipt]

  // ** call media **
  if (callMediaPort === null) return receipts

  const rtcMediaOrigin = await bindCallMediaPort(effects, callMediaPort)
  if (!(await hasMatchingPort(effects, callMediaPort))) return receipts

  const rtcMediaReceipt = await rtcMediaOrigin.export([
    sdk.createInterface(effects, {
      name: i18n('Call Media'),
      id: rtcMediaInterfaceId,
      description: i18n(
        'Audio and video for Element X calls, over UDP and TCP on the same port',
      ),
      type: 'api',
      masked: false,
      schemeOverride: null,
      username: null,
      path: '',
      query: {},
    }),
  ])

  return [...receipts, rtcMediaReceipt]
}

/** The domains the user has added to the Homeserver interface. */
export const homeserverHostnames = (effects: T.Effects) =>
  sdk.host.getOwn(effects, homeserverHostId, (host) => {
    const iface =
      host &&
      Object.values(host.bindings)
        .flatMap((b) => Object.values(b.interfaces))
        .find((i) => i.id === homeserverInterfaceId)
    return iface
      ? iface.addressInfo
          .filter({ kind: 'domain' })
          .hostnames.map((h) => h.hostname)
      : []
  })
