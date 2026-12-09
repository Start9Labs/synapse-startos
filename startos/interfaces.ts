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

// StartOS never moves a refused binding to its preferred port, so each refused
// candidate is retired and the next one bound until one is granted as itself.
async function bindCallMedia(effects: T.Effects) {
  const stored = await storeJson.read((s) => s.rtcMediaPort).once()
  const multi = sdk.MultiHost.of(effects, rtcMediaHostId)
  const candidates = stored
    ? [stored, ...rtcMediaPorts.filter((p) => p !== stored)]
    : rtcMediaPorts
  for (const port of candidates) {
    const origin = await multi.bindPort(port, {
      protocol: null,
      preferredExternalPort: port,
      secure: { ssl: false },
      addSsl: null,
    })
    const granted = (
      await sdk.getServicePortForward(effects, {
        hostId: rtcMediaHostId,
        internalPort: port,
      })
    )?.assignedPort
    if (granted === port) {
      if (port !== stored)
        await storeJson.merge(effects, { rtcMediaPort: port })
      return origin
    }
    await multi.retirePort(port)
  }
  return null
}

export const setInterfaces = sdk.setupInterfaces(async ({ effects }) => {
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
  const calls = (await storeJson.read((s) => s.calls).const(effects)) ?? false
  if (!calls) return receipts

  const rtcMediaOrigin = await bindCallMedia(effects)
  if (!rtcMediaOrigin) return receipts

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
})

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
