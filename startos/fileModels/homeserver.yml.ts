import { FileHelper, z } from '@start9labs/start-sdk'
import { totalmem } from 'os'
import { sdk } from '../sdk'
import {
  homeserverPort,
  placeholderServerName,
  postgresDb,
  postgresUser,
} from '../utils'

// shared constants
const defaultMaxUpload = '50M'

// Values this package ships in place of Synapse's own. Each is listed in
// README.md § homeserver.yaml with its upstream value, and every form that
// exposes one footnotes both numbers.
export const upstreamDefaults = {
  max_image_pixels: '32M',
  sync_response_cache_duration: '2m',
  remote_media_download_per_second: '87K',
  remote_media_download_burst_count: '500M',
} as const

// Synapse refuses to thumbnail anything larger, and a 48-50MP phone camera —
// the ordinary case now, not the exotic one — lands well past the stock 32M.
// The ceiling is RAM, not disk: Pillow decodes the whole bitmap to thumbnail
// it, so 64M costs roughly 192 MiB while one image is in flight.
export const defaultMaxImagePixels = '64M'

// Synapse's five stop at 800x600, which a 3x-DPI phone upscales. Two larger
// scales cover them; the crops and the small scales are upstream's.
export const defaultThumbnailSizes = [
  { width: 32, height: 32, method: 'crop' as const },
  { width: 96, height: 96, method: 'crop' as const },
  { width: 320, height: 240, method: 'scale' as const },
  { width: 640, height: 480, method: 'scale' as const },
  { width: 800, height: 600, method: 'scale' as const },
  { width: 1280, height: 960, method: 'scale' as const },
  { width: 1920, height: 1440, method: 'scale' as const },
]

// Upstream's five, which the Standard thumbnail preset restores.
export const upstreamThumbnailSizes = defaultThumbnailSizes.slice(0, 5)

// extracted defaults
const dbDefault = {
  args: {
    user: postgresUser,
    password: '',
    database: postgresDb,
    host: '127.0.0.1' as const,
    // Synapse runs every database query in Twisted's adbapi connection pool,
    // which is the only threadpool a monolith has. Left unset it falls to
    // Twisted's own min=3/max=5 rather than anything Synapse chose; 5/10 is
    // what the upstream playbook ships for every deployment.
    cp_min: 5 as const,
    cp_max: 10 as const,
  },
  name: 'psycopg2' as const,
}
const resourceDefault = {
  compress: false,
  names: ['client'] as ('client' | 'federation' | 'openid')[],
}
const listenerDefault = {
  bind_addresses: ['::1', '127.0.0.1'],
  port: homeserverPort,
  resources: [resourceDefault],
  tls: false,
  type: 'http',
  x_forwarded: true,
}

// extracted shapes
const dbShape = z
  .looseObject({
    args: z
      .looseObject({
        user: z.literal(postgresUser).catch(postgresUser),
        password: z.string().catch(''),
        database: z.literal(postgresDb).catch(postgresDb),
        host: z.literal('127.0.0.1').catch('127.0.0.1'),
        cp_min: z.literal(dbDefault.args.cp_min).catch(dbDefault.args.cp_min),
        cp_max: z.literal(dbDefault.args.cp_max).catch(dbDefault.args.cp_max),
      })
      .catch(dbDefault.args),
    name: z.literal('psycopg2').catch('psycopg2' as const),
  })
  .catch(dbDefault)

const resourceShape = z
  .looseObject({
    compress: z.boolean().catch(resourceDefault.compress),
    // `openid` is what lets the call authorization service confirm who a
    // caller is while federation is off; `federation` already includes it.
    names: z
      .array(z.enum(['client', 'federation', 'openid']))
      .catch(resourceDefault.names),
  })
  .catch(resourceDefault)

// Flags with no user-facing choice, each forced on because getting it wrong has
// a cost and getting it right has none: msc4028 is what makes push notifications
// fire for encrypted messages, and msc2409/msc3202 carry the to-device and
// one-time-key data an encrypted bridge needs. A hand-set `false` is still honoured.
const experimentalDefault = {
  msc4028_push_encrypted_events: true,
  msc2409_to_device_messages_enabled: true,
  msc3202_transaction_extensions: true,
}
const experimentalShape = z
  .looseObject({
    msc4028_push_encrypted_events: z.boolean().catch(true),
    msc2409_to_device_messages_enabled: z.boolean().catch(true),
    msc3202_transaction_extensions: z.boolean().catch(true),
    // Rendered by `main` while calls are on, removed while they are off:
    // msc4143 serves the unstable transports endpoint Element X asks,
    // msc4512 forwards `/rtc/livekit` requests to the call authorization
    // service, msc4502 lets that service check room membership, and msc4075
    // adds the push rules that make a call ring.
    msc4143_enabled: z.boolean().optional().catch(undefined),
    msc4502_enabled: z.boolean().optional().catch(undefined),
    msc4512_enabled: z.boolean().optional().catch(undefined),
    msc4075_enabled: z.boolean().optional().catch(undefined),
  })
  .catch(experimentalDefault)

// The upstream playbook's list, which is broader than Synapse's own example.
const urlPreviewIpRangeBlacklist = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  '192.0.0.0/24',
  '169.254.0.0/16',
  '192.88.99.0/24',
  '198.18.0.0/15',
  '192.0.2.0/24',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '::1/128',
  'fe80::/10',
  'fc00::/7',
  '2001:db8::/32',
  'ff00::/8',
  'fec0::/10',
]

// Autotuning evicts on the whole Synapse process's allocated memory, not on
// cache size, so this is an out-of-memory guard rather than a performance knob.
// It has to clear ordinary use — a real ten-user homeserver holds ~815 MiB, and
// the upstream playbook's memtotal/16 target sits below that on an 8 GiB box —
// while staying low enough to still catch runaway growth on a large one, where
// a pure fraction of RAM would put the threshold out of reach. Hence a floor
// and the playbook's own ceiling rather than its divisor.
const maxCacheBytes = Math.min(
  Math.max(totalmem() / 4, 1024 ** 3),
  2 * 1024 ** 3,
)
const mib = (bytes: number) => `${Math.round(bytes / 1024 ** 2)}M`

const cacheAutotuningDefault = {
  max_cache_memory_usage: mib(maxCacheBytes),
  target_cache_memory_usage: mib(maxCacheBytes / 2),
  min_cache_ttl: '5m',
}
const cacheAutotuningShape = z
  .looseObject({
    max_cache_memory_usage: z
      .string()
      .catch(cacheAutotuningDefault.max_cache_memory_usage),
    target_cache_memory_usage: z
      .string()
      .catch(cacheAutotuningDefault.target_cache_memory_usage),
    min_cache_ttl: z.string().catch(cacheAutotuningDefault.min_cache_ttl),
  })
  .catch(cacheAutotuningDefault)

// Sync responses are cached per (user, device, since-token), so a client that
// drops a long-poll and re-issues the identical request is answered from cache
// instead of recomputing. Mobile clients do this constantly on flaky links.
const cachesDefault = {
  cache_autotuning: cacheAutotuningDefault,
  sync_response_cache_duration: '5m',
}

// Absent means upstream applies, which is what the Rate Limits action's Normal
// preset writes — so these stay optional rather than carrying defaults.
const rateShape = z
  .looseObject({
    per_second: z.number().optional(),
    burst_count: z.number().optional(),
  })
  .optional()
  .catch(undefined)

const listenerShape = z
  .looseObject({
    bind_addresses: z.array(z.string()).catch(listenerDefault.bind_addresses),
    port: z.number().catch(listenerDefault.port),
    resources: z.array(resourceShape).catch(listenerDefault.resources),
    tls: z.boolean().catch(listenerDefault.tls),
    type: z.string().catch(listenerDefault.type),
    x_forwarded: z.boolean().catch(listenerDefault.x_forwarded),
  })
  .catch(listenerDefault)

const shape = z.looseObject({
  // enforced
  database: dbShape,
  listeners: z.array(listenerShape).catch([listenerDefault]),
  // Enforced, not defaulted. `synapse generate` writes its own
  // <server_name>.log.config and points here at it, which is a valid string, so
  // a .catch() never fires and the package's log config is never read — the
  // Config action's log level would write a file Synapse ignores.
  log_config: z
    .literal('/data/homeserver.log.config')
    .catch('/data/homeserver.log.config'),
  media_store_path: z.string().catch('/data/media_store'),
  pid_file: z.string().catch('/data/homeserver.pid'),
  report_stats: z.boolean().catch(false),
  suppress_key_server_warning: z.boolean().catch(true),

  // set by synapse generate, or carried over by the import action
  signing_key_path: z.string(),
  form_secret: z.string().optional(),
  macaroon_secret_key: z.string().optional(),
  registration_shared_secret: z.string().optional(),
  old_signing_keys: z
    .record(
      z.string(),
      z.looseObject({ key: z.string(), expired_ts: z.number() }),
    )
    .optional(),

  // set by actions
  server_name: z.string(),
  public_baseurl: z.string().catch(`https://${placeholderServerName}`),

  // configurable
  email: z
    .looseObject({
      // enforced
      enable_notifs: z.literal(true),
      require_transport_security: z.literal(true),
      // set by SMTP config
      force_tls: z.boolean().catch(false),
      notif_from: z.string(),
      smtp_host: z.string(),
      smtp_pass: z.string().optional(),
      smtp_port: z.number(),
      smtp_user: z.string(),
    })
    .nullable()
    .catch(null),
  // Rendered by `main` from the coturn dependency; absent when it can't be
  // resolved, which Synapse reads as "advertise no relay".
  turn_uris: z.array(z.string()).optional().catch(undefined),
  turn_shared_secret: z.string().optional().catch(undefined),
  turn_allow_guests: z.boolean().optional().catch(undefined),
  ip_range_whitelist: z.array(z.string()).optional().catch(undefined),
  // Rendered by `main` while calls are on and removed while they are off: the
  // call backend clients discover, how long a client may schedule its own
  // leave event for when it drops out of a call, and the throttle on keeping
  // that scheduled event alive.
  matrix_rtc: z
    .looseObject({
      transports: z.array(
        z.looseObject({
          type: z.string(),
          url: z.string().optional(),
          livekit_service_url: z.string().optional(),
        }),
      ),
    })
    .optional()
    .catch(undefined),
  max_event_delay_duration: z.string().optional().catch(undefined),
  rc_delayed_event_mgmt: rateShape,
  enable_registration: z.boolean().catch(false),
  // Synapse refuses to start with registration on and no verification of any
  // kind, so this tracks the registration mode rather than sitting permanently
  // true: a token requirement satisfies the same check.
  enable_registration_without_verification: z.boolean().catch(false),
  registration_requires_token: z.boolean().catch(false),
  // Synapse validates these as room aliases and refuses to start on a
  // malformed one, so the action pattern-checks before they land here.
  auto_join_rooms: z.array(z.string()).catch([]),
  allow_guest_access: z.boolean().catch(false),
  admin_contact: z.string().optional().catch(undefined),
  experimental_features: experimentalShape,
  push: z.looseObject({ include_content: z.boolean().catch(true) }).catch({
    include_content: true,
  }),
  url_preview_enabled: z.boolean().catch(false),
  // Present whether or not previews are on, because Synapse refuses to start
  // with previews enabled and no blocklist — so the two can never get out of
  // step. Wider than Synapse's own example: this is the upstream playbook's
  // list, and 10.0.0.0/8 is what keeps the spider off StartOS's container
  // bridge and off every other service on the LAN.
  url_preview_ip_range_blacklist: z
    .array(z.string())
    .catch(urlPreviewIpRangeBlacklist),
  rc_message: rateShape,
  rc_profile: rateShape,
  rc_registration: rateShape,
  rc_joins: z
    .looseObject({ local: rateShape, remote: rateShape })
    .optional()
    .catch(undefined),
  rc_invites: z
    .looseObject({
      per_room: rateShape,
      per_user: rateShape,
      per_issuer: rateShape,
    })
    .optional()
    .catch(undefined),
  rc_login: z
    .looseObject({
      address: rateShape,
      account: rateShape,
      failed_attempts: rateShape,
    })
    .optional()
    .catch(undefined),
  // Absent means upstream applies, which is what the Discoverability action's
  // Normal preset writes. Inner keys are optional for the same reason as the
  // rate limits: a half-written block on disk must survive rather than vanish.
  allow_public_rooms_over_federation: z.boolean().optional().catch(undefined),
  allow_public_rooms_without_auth: z.boolean().optional().catch(undefined),
  enable_room_list_search: z.boolean().optional().catch(undefined),
  room_list_publication_rules: z
    .array(
      z.looseObject({
        action: z.enum(['allow', 'deny']),
        user_id: z.string().optional(),
        alias: z.string().optional(),
        room_id: z.string().optional(),
      }),
    )
    .optional()
    .catch(undefined),
  user_directory: z
    .looseObject({
      enabled: z.boolean().optional(),
      search_all_users: z.boolean().optional(),
      prefer_local_users: z.boolean().optional(),
      exclude_remote_users: z.boolean().optional(),
    })
    .optional()
    .catch(undefined),
  require_auth_for_profile_requests: z.boolean().optional().catch(undefined),
  limit_profile_requests_to_users_who_share_rooms: z
    .boolean()
    .optional()
    .catch(undefined),
  include_profile_data_on_invite: z.boolean().optional().catch(undefined),
  caches: z
    .looseObject({
      cache_autotuning: cacheAutotuningShape,
      sync_response_cache_duration: z
        .string()
        .catch(cachesDefault.sync_response_cache_duration),
    })
    .catch(cachesDefault),
  limit_remote_rooms: z
    .looseObject({
      enabled: z.boolean().catch(false),
      complexity: z.number().catch(1),
      admins_can_join: z.boolean().catch(true),
    })
    .catch({ enabled: false, complexity: 1, admins_can_join: true }),
  federation_certificate_verification_whitelist: z.array(z.string()).catch([]),
  federation_domain_whitelist: z.array(z.string()).optional(),
  presence: z.looseObject({ enabled: z.boolean().catch(true) }).catch({
    enabled: true,
  }),
  // Absent means "keep remote media forever", which is Synapse's default.
  media_retention: z
    .looseObject({ remote_media_lifetime: z.string() })
    .optional()
    .catch(undefined),
  max_image_pixels: z.string().catch(defaultMaxImagePixels),
  // Generating on request rather than at upload is the only way an image
  // already on disk gains a size it was not thumbnailed for, at the cost of
  // CPU per request and an unbounded thumbnail directory.
  dynamic_thumbnails: z.boolean().catch(false),
  thumbnail_sizes: z
    .array(
      z.looseObject({
        width: z.number(),
        height: z.number(),
        method: z.enum(['crop', 'scale']),
      }),
    )
    .catch(defaultThumbnailSizes),
  // Byte sizes, not counts, and applied per requester: one user pulling a
  // photo-heavy backlog spends the burst alone and is then held to the
  // sustained rate while everyone else is unaffected.
  remote_media_download_per_second: z.string().optional().catch(undefined),
  remote_media_download_burst_count: z.string().optional().catch(undefined),
  trusted_key_servers: z
    .array(z.looseObject({ server_name: z.string() }))
    .catch([]),
  max_upload_size: z
    .string()
    .transform((s) =>
      ['B', 'K', 'M', 'G'].includes(s.at(-1) || '') &&
      typeof Number(s.slice(0, -1)) === 'number'
        ? s
        : defaultMaxUpload,
    )
    .catch(defaultMaxUpload),
  app_service_config_files: z.array(z.string()).catch([]),
})

export const homeserverYaml = FileHelper.yaml(
  {
    base: sdk.volumes.main,
    subpath: 'homeserver.yaml',
  },
  shape,
)
