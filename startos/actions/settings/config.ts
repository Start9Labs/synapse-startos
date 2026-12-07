import {
  defaultLogLevel,
  homeserverLogConfig,
} from '../../fileModels/homeserver.log.config'
import { homeserverYaml } from '../../fileModels/homeserver.yml'
import { storeJson } from '../../fileModels/store.json'
import { i18n } from '../../i18n'
import { sdk } from '../../sdk'

const { InputSpec, Value } = sdk

export const inputSpec = InputSpec.of({
  calls: Value.toggle({
    name: i18n('Element X Calls'),
    description: i18n(
      'Run the call server that voice and video calls in Element X need, one-to-one and group alike. Calls work on your local network straight away; for calls over the internet, enable the public IPv4 address on the new "Call Media" interface and forward its port, TCP and UDP. Element X cannot call Element Classic, which uses the relay below.',
    ),
    default: false,
  }),
  turn: Value.toggle({
    name: i18n('Element Classic Call Relay'),
    description: i18n(
      'Relay one-to-one calls from Element Classic and other older clients through the Coturn service, so they connect when both parties are behind NAT or a restrictive firewall. Requires Coturn to be installed and running with a public domain of its own; until it is, these calls fall back to a direct connection. Element X calls do not use it.',
    ),
    default: false,
  }),
  presence: Value.toggle({
    name: i18n('Presence'),
    description: i18n(
      'Share online/offline status and "last seen" times between users, including with users on other homeservers. Turning this off reduces CPU, database, and federation traffic.',
    ),
    default: true,
  }),
  url_previews: Value.toggle({
    name: i18n('Link Previews'),
    description: i18n(
      'Show a title, summary and thumbnail under links posted in chat. Your server fetches the page to build the preview, so it is your server rather than each of your users that contacts the site. Requests to private and loopback address ranges are refused, which keeps the fetcher away from everything else on your network.',
    ),
    default: false,
  }),
  push_include_content: Value.toggle({
    name: i18n('Message Text in Notifications'),
    description: i18n(
      'Include the message itself in push notifications, rather than only who sent it and where. Turning this off means notifications give nothing away on a locked screen, at the cost of having to open the app to see what was said. Encrypted messages never include their text either way.',
    ),
    default: true,
  }),
  admin_contact: Value.text({
    name: i18n('Admin Contact'),
    description: i18n(
      'How to reach you, shown to your users if the server ever refuses an action because it has hit a resource limit. A mailto: link is the usual form.',
    ),
    required: false,
    default: null,
    placeholder: 'mailto:admin@example.com',
  }),
  log_level: Value.select({
    name: i18n('Log Level'),
    description: i18n(
      'How much detail Synapse writes to its logs.\n- Debug: very noisy; turn it on only while chasing a specific problem\n- Info: records every request; useful while setting things up\n- Warning: quieter; what most servers should sit on day to day\n- Error: records only failures',
    ),
    default: defaultLogLevel,
    values: {
      DEBUG: i18n('Debug'),
      INFO: i18n('Info'),
      WARNING: i18n('Warning'),
      ERROR: i18n('Error'),
    },
  }),
})

export const config = sdk.Action.withInput(
  // id
  'config',

  // metadata
  async ({ effects }) => ({
    name: i18n('Config'),
    description: i18n('Configure your Synapse homeserver.'),
    warning: null,
    allowedStatuses: 'any',
    group: i18n('Settings'),
    visibility: 'enabled',
  }),

  // form input specification
  inputSpec,

  // optionally pre-fill the input form
  async ({ effects }) => {
    const turn = (await storeJson.read((s) => s.turn).const(effects)) ?? false
    const calls = (await storeJson.read((s) => s.calls).const(effects)) ?? false
    const logLevel =
      (await homeserverLogConfig.read((c) => c.root.level).const(effects)) ??
      defaultLogLevel
    const yaml = await homeserverYaml.read().const(effects)
    if (!yaml) {
      return { calls, turn, log_level: logLevel }
    }
    const { admin_contact, presence, push, url_preview_enabled } = yaml

    return {
      admin_contact: admin_contact ?? null,
      log_level: logLevel,
      calls,
      turn,
      presence: presence.enabled,
      url_previews: url_preview_enabled,
      push_include_content: push.include_content,
    }
  },

  // the execution function
  async ({ effects, input }) => {
    // `main` reads both: it resolves the Coturn endpoint and renders the
    // turn_* keys, and starts the call backend and renders its Synapse
    // settings, so nothing here writes those directly.
    await storeJson.merge(effects, { calls: input.calls, turn: input.turn })
    await homeserverLogConfig.merge(effects, {
      root: { level: input.log_level },
    })

    await homeserverYaml.merge(effects, {
      admin_contact: input.admin_contact ?? undefined,
      presence: { enabled: input.presence },
      url_preview_enabled: input.url_previews,
      push: { include_content: input.push_include_content },
    })
  },
)
