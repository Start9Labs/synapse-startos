import { T } from '@start9labs/start-sdk'
import { isDeepStrictEqual } from 'node:util'
import { sdk } from './sdk'

export function hasInvalidProfilePrivacy(config: {
  require_auth_for_profile_requests?: boolean
  limit_profile_requests_to_users_who_share_rooms?: boolean
}) {
  return (
    config.limit_profile_requests_to_users_who_share_rooms === true &&
    config.require_auth_for_profile_requests !== true
  )
}

export const discoverabilitySettings = {
  private: {
    allow_public_rooms_over_federation: false,
    allow_public_rooms_without_auth: false,
    enable_room_list_search: false,
    room_list_publication_rules: [{ action: 'deny' as const }],
    user_directory: {
      enabled: true,
      search_all_users: false,
      prefer_local_users: true,
      exclude_remote_users: true,
    },
    require_auth_for_profile_requests: true,
    limit_profile_requests_to_users_who_share_rooms: true,
    include_profile_data_on_invite: false,
  },
  public: {
    allow_public_rooms_over_federation: true,
    allow_public_rooms_without_auth: true,
    enable_room_list_search: true,
    room_list_publication_rules: [{ action: 'allow' as const }],
    user_directory: {
      enabled: true,
      search_all_users: true,
      prefer_local_users: false,
      exclude_remote_users: false,
    },
    require_auth_for_profile_requests: false,
    limit_profile_requests_to_users_who_share_rooms: false,
    include_profile_data_on_invite: true,
  },
}

export const normalDiscoverabilitySettings = Object.fromEntries(
  Object.keys(discoverabilitySettings.public).map((key) => [key, undefined]),
)

export function matchesDiscoverabilitySettings(
  config: Record<string, unknown>,
  settings: Record<string, unknown>,
) {
  return Object.entries(settings).every(([key, value]) =>
    isDeepStrictEqual(config[key], value),
  )
}

export const homeserverPort = 8008
export const nginxPort = 80
export const adminPort = 8080
export const postgresUser = 'synapse' as const
export const postgresDb = 'synapse' as const

export const psql = (
  effects: T.Effects,
  password: string,
  name: string,
  args: string[],
) =>
  sdk.SubContainer.withTemp(
    effects,
    { imageId: 'postgres' },
    sdk.Mounts.of(),
    name,
    (pg) =>
      pg.execFail(
        [
          'psql',
          '-h',
          '127.0.0.1',
          '-U',
          postgresUser,
          '-d',
          postgresDb,
          ...args,
        ],
        { env: { PGPASSWORD: password } },
      ),
  )

export const accountStanding = async (
  effects: T.Effects,
  password: string,
  user: string,
) =>
  (
    await psql(effects, password, 'find-admin', [
      '-tAc',
      `SELECT CASE WHEN deactivated = 1 THEN 'deactivated' WHEN admin = 1 THEN 'admin' ELSE 'user' END FROM users WHERE name = '${sqlLiteral(user)}'`,
    ])
  ).stdout
    .toString()
    .trim()

export function sqlLiteral(s: string): string {
  return s.replace(/'/g, "''")
}

export const mountpoint = '/data'

// The identity `/start.py generate` mints on install, before the user picks a
// real one. Also the marker for "this homeserver has never been claimed".
export const placeholderServerName = 'placeholder.com'

// Where the operator stages an existing homeserver for the Import Existing
// Homeserver action. Volume-relative — prefix with `mountpoint` for the paths a
// subcontainer sees. `media_store/` is rsynced straight to its final home
// rather than staged here, because it is far too large to copy twice.
export const importSubpath = 'import'
export const importConfigSubpath = `${importSubpath}/homeserver.yaml`
export const importDumpSubpath = `${importSubpath}/synapse.dump`
export const importKeySubpath = `${importSubpath}/signing.key`

export const mount = sdk.Mounts.of().mountVolume({
  volumeId: 'main',
  subpath: null,
  mountpoint,
  readonly: false,
})

// Element X calls (MatrixRTC): the bundled LiveKit server and lk-jwt-service,
// its authorization service. Both sit behind nginx on the Homeserver
// interface's own domain, under these two prefixes.
export const livekitPathPrefix = '/livekit/sfu'
export const lkJwtPathPrefix = '/livekit/jwt'
// LiveKit's signalling and API port, reached only through nginx.
export const livekitPort = 7880
// LiveKit's media port: ICE over UDP and over TCP share the number, so one
// forward on the user's router carries both.
export const rtcMediaPort = 7881
export const rtcMediaHostId = 'rtc-media'
export const rtcMediaInterfaceId = 'rtc-media'
// lk-jwt-service, on loopback only. 8080 is the Admin Dashboard's.
export const lkJwtPort = 8090
// Where lk-jwt-service's appservice registration lives, volume-relative; and
// where its subcontainer mounts the directory that holds it.
export const lkJwtRegistrationSubpath = 'rtc/lk-jwt-service.yaml'
export const lkJwtRegistrationMountpoint = '/etc/lk-jwt-service'
// Element Call's own requirements for a homeserver it calls through: key
// sharing is bursty, and each participant refreshes its scheduled leave event
// every few seconds. Sending Messages never drops below the first while calls
// are on; the second has no form of its own.
export const callsMessageFloor = { per_second: 0.5, burst_count: 30 }
export const callsDelayedEventMgmt = { per_second: 1, burst_count: 20 }
// Synapse's own `rc_message`, read from the shipped image.
export const stockRcMessage = { per_second: 0.2, burst_count: 10 }

type Rate = { per_second?: number; burst_count?: number }

export const isCallsMessageFloor = (rate: Rate | undefined) =>
  rate?.per_second === callsMessageFloor.per_second &&
  rate?.burst_count === callsMessageFloor.burst_count

/**
 * The `rc_message` to write. While calls are on it is never below
 * {@link callsMessageFloor}, and anything above it is left alone. While they
 * are off, a value that is exactly the floor is the one calls put there, and
 * is taken back out so the Rate Limits action reads Normal again.
 */
export function callsMessageLimit(current: Rate | undefined, calls: boolean) {
  if (!calls) return isCallsMessageFloor(current) ? undefined : current
  return {
    per_second: Math.max(
      current?.per_second ?? stockRcMessage.per_second,
      callsMessageFloor.per_second,
    ),
    burst_count: Math.max(
      current?.burst_count ?? stockRcMessage.burst_count,
      callsMessageFloor.burst_count,
    ),
  }
}

/**
 * nginx locations for the call backend. LiveKit's signalling, its Twirp API
 * and lk-jwt-service's endpoints are all root-relative, so each prefix is
 * stripped on the way through.
 */
export const rtcNginxLocations = ({ withJwt }: { withJwt: boolean }) => `
    location ^~ ${livekitPathPrefix}/ {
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
${
  withJwt
    ? `
    location ^~ ${lkJwtPathPrefix}/ {
        proxy_pass http://127.0.0.1:${lkJwtPort}/;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
`
    : ''
}`

/**
 * LiveKit's configuration, as JSON (which its YAML parser reads). LiveKit
 * rejects any key it does not know, so nothing speculative goes in here.
 */
export function renderLivekitConfig(params: {
  key: string
  secret: string
  v4: string | null
  v6: string | null
  logLevel: 'debug' | 'info' | 'warn' | 'error'
}) {
  const nodeIp = [params.v4, params.v6].filter((ip) => ip).join(',')
  return JSON.stringify(
    {
      port: livekitPort,
      // Only nginx reaches signalling and the API.
      bind_addresses: ['127.0.0.1'],
      rtc: {
        udp_port: rtcMediaPort,
        tcp_port: rtcMediaPort,
        use_external_ip: false,
        // A plain "v4,v6" string: LiveKit ignores any other shape and falls
        // back to the container's own unreachable address.
        ...(nodeIp ? { node_ip: nodeIp } : {}),
        // Without an IPv6 to put in its place, the container's private one
        // would be advertised as it is.
        ...(params.v6 ? {} : { ips: { excludes: ['fc00::/7'] } }),
      },
      keys: { [params.key]: params.secret },
      // lk-jwt-service creates each call's room itself, for callers it has
      // authorized; left on, LiveKit would make one for anyone with a token.
      room: { auto_create: false },
      // Participant joins and drops, which lk-jwt-service needs to send a
      // dropped caller's leave event.
      webhook: {
        api_key: params.key,
        urls: [`http://127.0.0.1:${lkJwtPort}/sfu_webhook`],
      },
      logging: { level: params.logLevel },
    },
    null,
    2,
  )
}

// The external Coturn package Synapse advertises to clients for TURN relay.
export const coturnId = 'coturn'
export const coturnVersionRange = '>=4.18.0:6'
export const coturnHostId = 'turn'
export const coturnInterfaceId = 'turn'
// Coturn publishes its shared secret at `turn-secret` on its `public` volume.
export const coturnMountpoint = '/mnt/coturn'
export const coturnSecretPath = `${coturnMountpoint}/turn-secret`
