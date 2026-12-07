import { utils } from '@start9labs/start-sdk'
import { homeserverLogConfig } from '../fileModels/homeserver.log.config'
import { homeserverYaml } from '../fileModels/homeserver.yml'
import { lkJwtRegistrationYaml } from '../fileModels/lkJwtRegistration.yaml'
import { storeJson } from '../fileModels/store.json'
import { sdk } from '../sdk'
import { lkJwtPort, mount, placeholderServerName } from '../utils'

export const seedFiles = sdk.setupOnInit(async (effects, kind) => {
  await homeserverLogConfig.merge(effects, {})

  if (kind === 'install') {
    const postgresPassword = utils.getDefaultString({
      charset: 'a-z,A-Z,0-9',
      len: 22,
    })

    // Generate initial synapse config with placeholder server name
    await sdk.SubContainer.withTemp(
      effects,
      { imageId: 'synapse' },
      mount,
      'gen-config',
      (subc) =>
        subc.execFail(['/start.py', 'generate'], {
          env: {
            SYNAPSE_SERVER_NAME: placeholderServerName,
            SYNAPSE_REPORT_STATS: 'no',
            SYNAPSE_CONFIG_DIR: '/data',
          },
        }),
    )

    // Must run after synapse generate, which creates signing_key_path, server_name
    await homeserverYaml.merge(effects, {
      database: { args: { password: postgresPassword } },
      limit_remote_rooms: {
        enabled: true,
        complexity: 5,
        admins_can_join: true,
      },
    })

    await storeJson.merge(effects, { adminPasswordSet: false })
  } else {
    await storeJson.merge(effects, {})
    await homeserverYaml.merge(effects, {})
  }

  // The call backend's credentials, minted once on whichever start first
  // lacks them, whether or not calls are on yet: switching calls on is then
  // only a restart. Read once — init re-runs on any change it `.const()`s,
  // and these are written here.
  const store = await storeJson.read().once()
  if (!store?.livekitKey || !store.livekitSecret) {
    await storeJson.merge(effects, {
      livekitKey: `synapse-${utils.getDefaultString({ charset: 'a-z,0-9', len: 12 })}`,
      // LiveKit logs an error for any secret shorter than 32 characters.
      livekitSecret: utils.getDefaultString({
        charset: 'a-z,A-Z,0-9',
        len: 48,
      }),
    })
  }

  // A registration that will not parse is replaced like a missing one: its
  // tokens are only ever read back from this file.
  const registration = await lkJwtRegistrationYaml
    .read()
    .once()
    .catch(() => null)
  if (!registration) {
    const token = () =>
      utils.getDefaultString({ charset: 'a-z,A-Z,0-9', len: 48 })
    await lkJwtRegistrationYaml.write(effects, {
      id: 'lk-jwt-service',
      url: null,
      as_token: token(),
      hs_token: token(),
      sender_localpart: '_lk_jwt_service',
      namespaces: { users: [{ regex: '.*', exclusive: false }] },
      'io.element.msc4502.scopes': [
        'urn:matrix:client:io.element.msc4502:rooms:is_joined',
      ],
      'io.element.msc4512.proxy_prefix': 'rtc/livekit',
      'io.element.msc4512.proxy_url': `http://127.0.0.1:${lkJwtPort}`,
    })
  }
})
