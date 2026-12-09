import { FileHelper, smtpShape, z } from '@start9labs/start-sdk'
import { sdk } from '../sdk'
import { optionalText } from '../utils'

const shape = z.looseObject({
  smtp: smtpShape.transform((smtp) => {
    if (smtp.selection === 'system') {
      smtp.value.customFrom = optionalText(smtp.value.customFrom)
    } else if (smtp.selection === 'custom') {
      const credentials = smtp.value.provider.value
      credentials.password = optionalText(credentials.password)
    }
    return smtp
  }),
  adminUsername: z.string().catch('admin').default('admin'),
  pendingAdminPassword: z.string().nullable().catch(null).default(null),
  turn: z.boolean().catch(false).default(false),
  // Element X calls: the bundled LiveKit server and its authorization
  // service. Off until switched on in the Config action.
  calls: z.boolean().catch(false).default(false),
  // The Call Media port StartOS granted as itself; setInterfaces settles it.
  rtcMediaPort: z.number().optional().catch(undefined),
  // LiveKit's API key pair, minted by init on the first start that lacks it.
  // The authorization service signs call tokens with it and LiveKit verifies
  // them, so both read it from here.
  livekitKey: z.string().optional().catch(undefined),
  livekitSecret: z.string().optional().catch(undefined),
  // Set by the import action, consumed by the restore-import oneshot on the
  // next start — pg_restore needs the Postgres daemon the action can't run.
  pendingImport: z.boolean().catch(false).default(false),
  adminPasswordSet: z.boolean().optional().catch(undefined),
})

export const storeJson = FileHelper.json(
  { base: sdk.volumes.main, subpath: 'store.json' },
  shape,
)
