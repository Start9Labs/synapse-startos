import { FileHelper, z } from '@start9labs/start-sdk'
import { sdk } from '../sdk'
import { lkJwtRegistrationSubpath } from '../utils'

// The appservice registration for the bundled call authorization service
// (lk-jwt-service). Synapse reads it to forward `/rtc/livekit` requests to the
// service and to let it check room membership; the service reads the same file
// for its two tokens. It lives outside `appservices/` so the App Services
// actions neither list nor delete it.
//
// Every key below is the package's, written by init and never edited by hand:
// - `url: null` — the service wants no event traffic
// - a non-exclusive `.*` user namespace — it schedules and refreshes each
//   caller's leave event on that caller's behalf, which Synapse allows only for
//   users inside the namespace
const shape = z.looseObject({
  id: z.literal('lk-jwt-service').catch('lk-jwt-service'),
  url: z.null().catch(null),
  as_token: z.string(),
  hs_token: z.string(),
  sender_localpart: z.literal('_lk_jwt_service').catch('_lk_jwt_service'),
  namespaces: z
    .looseObject({
      users: z.array(
        z.looseObject({ regex: z.string(), exclusive: z.boolean() }),
      ),
    })
    .catch({ users: [{ regex: '.*', exclusive: false }] }),
  'io.element.msc4502.scopes': z
    .array(z.string())
    .catch(['urn:matrix:client:io.element.msc4502:rooms:is_joined']),
  'io.element.msc4512.proxy_prefix': z
    .literal('rtc/livekit')
    .catch('rtc/livekit'),
  'io.element.msc4512.proxy_url': z.string(),
})

export const lkJwtRegistrationYaml = FileHelper.yaml(
  { base: sdk.volumes.main, subpath: lkJwtRegistrationSubpath },
  shape,
)
