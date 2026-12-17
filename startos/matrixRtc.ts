import { T, YAML } from '@start9labs/start-sdk'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { LogLevel } from './fileModels/homeserver.log.config'
import {
  homeserverConfigPath,
  type HomeserverConfig,
} from './fileModels/homeserver.yml'
import {
  lkJwtRegistrationDir,
  lkJwtRegistrationName,
  lkJwtRegistrationPath,
  lkJwtRegistrationYaml,
} from './fileModels/lkJwtRegistration.yaml'
import { storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import {
  homeserverHostId,
  homeserverInterfaceId,
  matchingCallMediaPorts,
} from './interfaces'
import { sdk } from './sdk'
import {
  homeserverPort,
  lkJwtPort,
  mountpoint,
  nginxPort,
  rtcMediaHostId,
  rtcMediaInterfaceId,
  rtcMediaPorts,
} from './utils'

export const matrixRtcConfigPath = '/etc/synapse-matrix-rtc.yaml'
const livekitConfigPath = '/etc/livekit.yaml'
const livekitPath = '/livekit/sfu'
const lkJwtPath = '/livekit/jwt'
const livekitPort = 7880
const lkJwtMountpoint = '/etc/lk-jwt-service'
const nginxTlsDir = '/etc/nginx/rtc'
const nginxCertPath = `${nginxTlsDir}/loopback.crt`
const nginxKeyPath = `${nginxTlsDir}/loopback.key`
const messageFloor = { per_second: 0.5, burst_count: 30 }
const logLevels = {
  DEBUG: 'debug',
  INFO: 'info',
  WARNING: 'warn',
  ERROR: 'error',
} as const

type CallMediaAddresses = {
  isPublic: boolean
  // Every candidate at the preferred visibility; LiveKit advertises the first.
  addresses: string[]
}

type CallMedia = {
  port: number
  v4: CallMediaAddresses
  v6: CallMediaAddresses
}

function renderSynapseOverlay(
  config: HomeserverConfig,
  livekitUrl: string,
  jwtUrl: string,
) {
  const rate = config.rc_message
  return YAML.stringify({
    matrix_rtc: {
      transports: [
        { type: 'm.livekit', url: livekitUrl },
        { type: 'livekit', url: livekitUrl, livekit_service_url: jwtUrl },
      ],
      // lk-jwt-service 0.10.0 serves the stable MSC4195 endpoints. Synapse
      // advertises them itself only when no appservice proxies them.
      advertise_msc4195_stable: true,
    },
    // Synapse replaces entire top-level sections when layering configuration.
    experimental_features: {
      ...config.experimental_features,
      msc4143_enabled: true,
      msc4502_enabled: true,
      msc4512_enabled: true,
      msc4075_enabled: true,
    },
    max_event_delay_duration: '24h',
    rc_delayed_event_mgmt: { per_second: 1, burst_count: 20 },
    // The RTC floor never changes the saved Sending Messages limit.
    rc_message: {
      ...rate,
      per_second: Math.max(
        rate?.per_second ?? messageFloor.per_second,
        messageFloor.per_second,
      ),
      burst_count: Math.max(
        rate?.burst_count ?? messageFloor.burst_count,
        messageFloor.burst_count,
      ),
    },
    app_service_config_files: [
      ...new Set([...config.app_service_config_files, lkJwtRegistrationPath]),
    ],
  })
}

export function readCallMedia(effects: T.Effects) {
  return sdk.host.getOwn(effects, rtcMediaHostId, (host): CallMedia | null => {
    for (const port of matchingCallMediaPorts(host)) {
      const binding = host?.bindings[port]
      const iface = binding?.interfaces[rtcMediaInterfaceId]
      if (!binding?.enabled || !iface) continue

      // LiveKit rewrites ICE addresses, not ports.
      const addresses = iface.addressInfo.nonLocal.filter({
        predicate: (h) => h.port === port,
      })
      const ipv4 = addresses.filter({ kind: 'ipv4' }).hostnames
      const ipv6 = addresses
        .filter({ kind: 'ipv6' })
        .hostnames.filter((h) => /^[23]/.test(h.hostname))
      const candidates = (hostnames: typeof ipv4): CallMediaAddresses => {
        const publicOnes = hostnames.filter((h) => h.public)
        const isPublic = publicOnes.length > 0
        const preferred = isPublic ? publicOnes : hostnames
        return {
          isPublic,
          addresses: [...new Set(preferred.map((h) => h.hostname))],
        }
      }

      return { port, v4: candidates(ipv4), v6: candidates(ipv6) }
    }
    return null
  })
}

function renderLivekitConfig(params: {
  port: number
  key: string
  secret: string
  v4?: string
  v6?: string
  logLevel: (typeof logLevels)[LogLevel]
}) {
  const nodeIp = [params.v4, params.v6].filter(Boolean).join(',')
  return YAML.stringify({
    port: livekitPort,
    bind_addresses: ['127.0.0.1'],
    rtc: {
      udp_port: params.port,
      tcp_port: params.port,
      use_external_ip: false,
      // LiveKit accepts one comma-separated string for both address families.
      ...(nodeIp ? { node_ip: nodeIp } : {}),
      ...(params.v6 ? {} : { ips: { excludes: ['fc00::/7'] } }),
    },
    keys: { [params.key]: params.secret },
    room: { auto_create: false },
    webhook: {
      api_key: params.key,
      urls: [`http://127.0.0.1:${lkJwtPort}/sfu_webhook`],
    },
    logging: { level: params.logLevel },
  })
}

// Both upstreams expect root-relative paths.
const livekitLocation = `
    location ^~ ${livekitPath}/ {
        proxy_pass http://127.0.0.1:${livekitPort}/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }
`
const lkJwtLocation = `
    location ^~ ${lkJwtPath}/ {
        proxy_pass http://127.0.0.1:${lkJwtPort}/;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
`

async function configureLoopback(
  effects: T.Effects,
  serverName: string,
  nginxRootfs: string,
  jwtRootfs: string,
) {
  const cert = (
    await sdk.getSslCertificate(effects, [serverName]).const()
  ).join('')
  const key = await sdk.getSslKey(effects, { hostnames: [serverName] })
  await mkdir(`${nginxRootfs}${nginxTlsDir}`, { recursive: true })
  await writeFile(`${nginxRootfs}${nginxCertPath}`, cert)
  await writeFile(`${nginxRootfs}${nginxKeyPath}`, key, { mode: 0o600 })

  // lk-jwt-service uses the advertised name for LiveKit and OpenID.
  await writeFile(
    `${jwtRootfs}/etc/hosts`,
    `127.0.0.1 localhost\n::1 localhost\n127.0.0.1 ${serverName}\n::1 ${serverName}\n`,
  )
  const bundle = `${jwtRootfs}/etc/ssl/certs/ca-certificates.crt`
  const rootCa = (await sdk.getRootCa(effects)).trim()
  const systemCas = await readFile(bundle, 'utf8').catch(() => '')
  if (!systemCas.includes(rootCa)) {
    await writeFile(bundle, `${systemCas.trimEnd()}\n${rootCa}\n`)
  }
}

async function probeBackend(
  url: string,
  readyMessage: string,
  notReadyMessage: string,
) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) })
    await response.text()
    if (response.ok)
      return { result: 'success' as const, message: readyMessage }
  } catch {}
  return { result: 'failure' as const, message: notReadyMessage }
}

const livekitReady = () =>
  probeBackend(
    `http://127.0.0.1:${livekitPort}/`,
    i18n('The call media server is ready'),
    i18n('The call media server is not ready'),
  )
const lkJwtReady = () =>
  probeBackend(
    `http://127.0.0.1:${lkJwtPort}/healthz`,
    i18n('The call authorization service is ready'),
    i18n('The call authorization service is not ready'),
  )

export function callsHealth(effects: T.Effects, media: CallMedia | null) {
  const homeserverPublic = sdk.host.getOwn(
    effects,
    homeserverHostId,
    (host) =>
      !!host?.bindings[nginxPort]?.interfaces[homeserverInterfaceId]
        ?.addressInfo.public.hostnames.length,
  )

  return {
    ready: {
      display: i18n('Element X Calls'),
      trigger: sdk.trigger.statusTrigger(30_000, {
        starting: 5_000,
        failure: 5_000,
      }),
      fn: async () => {
        if (!media) {
          return {
            result: 'failure' as const,
            message: i18n(
              'Call Media has no matching port. Free one of ${ports}, then turn Element X Calls off and on in Config.',
              { ports: rtcMediaPorts.join(', ') },
            ),
          }
        }
        for (const probe of [livekitReady, lkJwtReady]) {
          const status = await probe()
          if (status.result !== 'success') return status
        }
        const families = [
          ['IPv4', media.v4],
          ['IPv6', media.v6],
        ] as const
        const available = families.filter(
          ([, { addresses }]) => addresses.length > 0,
        )
        if (!available.length) {
          return {
            result: 'failure' as const,
            message: i18n(
              'Enable an IPv4 or global IPv6 address on the Call Media interface.',
            ),
          }
        }
        const publicFamilies = available.filter(([, family]) => family.isPublic)
        if (!publicFamilies.length && (await homeserverPublic.once())) {
          return {
            result: 'failure' as const,
            message: i18n(
              'Calls reach only your local network. For calls over the internet, enable a public IPv4 address on the "Call Media" interface and forward port ${port}, TCP and UDP.',
              { port: String(media.port) },
            ),
          }
        }
        // A public candidate cannot cover callers restricted to another family.
        const checkedFamilies = publicFamilies.length
          ? publicFamilies
          : available.slice(0, 1)
        const ambiguous = checkedFamilies.find(
          ([, { addresses }]) => addresses.length > 1,
        )
        if (ambiguous) {
          const [family, { addresses }] = ambiguous
          return {
            result: 'failure' as const,
            message: i18n(
              'Calls can use only one ${family} address, but ${count} are enabled on Call Media: ${addresses}. Disable the ones callers should not use.',
              {
                family,
                count: String(addresses.length),
                addresses: addresses.join(', '),
              },
            ),
          }
        }
        if (publicFamilies.length) {
          return {
            result: 'success' as const,
            message: i18n(
              'Calls advertise a public address on the Call Media interface.',
            ),
          }
        }
        return {
          result: 'disabled' as const,
          message: i18n(
            'No public address is advertised. Calls reach only your local network.',
          ),
        }
      },
    },
    // A dependency would pause this check when that daemon fails.
    requires: [],
  }
}

export async function prepareMatrixRtc(
  effects: T.Effects,
  {
    config,
    media,
    logLevel,
    synapseRootfs,
    nginxRootfs,
    serverWellKnown,
  }: {
    config: HomeserverConfig
    media: CallMedia
    logLevel: LogLevel
    synapseRootfs: string
    nginxRootfs: string
    serverWellKnown: string
  },
) {
  const serverName = config.server_name
  const livekitUrl = `wss://${serverName}${livekitPath}`
  const jwtUrl = `https://${serverName}${lkJwtPath}`
  const keys = await storeJson
    .read((s) =>
      s.livekitKey && s.livekitSecret
        ? { key: s.livekitKey, secret: s.livekitSecret }
        : null,
    )
    .const(effects)
  if (!keys) throw new Error('LiveKit API key missing from store.json')
  await lkJwtRegistrationYaml.read().const(effects)

  const livekitSub = sdk.SubContainer.of(
    effects,
    { imageId: 'livekit' },
    sdk.Mounts.of(),
    'livekit-sub',
  )
  const lkJwtSub = sdk.SubContainer.of(
    effects,
    { imageId: 'lk-jwt-service' },
    sdk.Mounts.of().mountVolume({
      volume: sdk.volumes.main,
      subpath: lkJwtRegistrationDir,
      mountpoint: lkJwtMountpoint,
      readonly: true,
    }),
    'lk-jwt-sub',
  )

  await writeFile(
    `${synapseRootfs}${matrixRtcConfigPath}`,
    renderSynapseOverlay(config, livekitUrl, jwtUrl),
    { mode: 0o600 },
  )
  const rtcLogLevel = logLevels[logLevel]
  await writeFile(
    `${await livekitSub.rootfs}${livekitConfigPath}`,
    renderLivekitConfig({
      port: media.port,
      ...keys,
      v4: media.v4.addresses[0],
      v6: media.v6.addresses[0],
      logLevel: rtcLogLevel,
    }),
    { mode: 0o600 },
  )
  await configureLoopback(
    effects,
    serverName,
    nginxRootfs,
    await lkJwtSub.rootfs,
  )

  return {
    synapseCommand: [
      '/start.py',
      'run',
      '--keys-directory',
      mountpoint,
      '--config-path',
      homeserverConfigPath,
      '--config-path',
      matrixRtcConfigPath,
    ] as const,
    nginxLocations: `${livekitLocation}${lkJwtLocation}`,
    nginxLoopbackServer: `
server {
    listen 127.0.0.1:443 ssl;
    listen [::1]:443 ssl;
    server_name ${serverName};
    access_log off;

    ssl_certificate     ${nginxCertPath};
    ssl_certificate_key ${nginxKeyPath};

    ${serverWellKnown}
${livekitLocation}
    location /_matrix {
        proxy_pass http://localhost:${homeserverPort};
    }
}
`,
    livekit: {
      subcontainer: livekitSub,
      exec: { command: sdk.useEntrypoint(['--config', livekitConfigPath]) },
      ready: { display: null, fn: livekitReady },
      requires: [],
    },
    lkJwt: {
      subcontainer: lkJwtSub,
      exec: {
        command: ['/lk-jwt-service'] as const,
        env: {
          LIVEKIT_URL: livekitUrl,
          LIVEKIT_KEY: keys.key,
          LIVEKIT_SECRET: keys.secret,
          LIVEKIT_JWT_BIND: `127.0.0.1:${lkJwtPort}`,
          LIVEKIT_HS_SERVER_NAME: serverName,
          LIVEKIT_AS_REGISTRATION_FILE: `${lkJwtMountpoint}/${lkJwtRegistrationName}`,
          // Federation-relayed callers need no SFU of their own to publish.
          LIVEKIT_REMOTE_CAN_PUBLISH_HOMESERVERS: '*',
          LIVEKIT_CS_API_URL_OVERRIDES: `${serverName}=http://127.0.0.1:${homeserverPort}`,
          LIVEKIT_LOG_LEVEL: rtcLogLevel,
        },
      },
      ready: { display: null, fn: lkJwtReady },
      requires: ['livekit' as const],
    },
  }
}
