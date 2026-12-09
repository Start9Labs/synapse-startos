import { T } from '@start9labs/start-sdk'
import { writeFile } from 'fs/promises'
import { appserviceRegistrationYaml } from './fileModels/appserviceRegistration.yaml'
import {
  defaultLogLevel,
  homeserverLogConfig,
} from './fileModels/homeserver.log.config'
import {
  homeserverConfigPath,
  homeserverYaml,
} from './fileModels/homeserver.yml'
import { storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import {
  callsHealth,
  matrixRtcConfigPath,
  prepareMatrixRtc,
  readCallMedia,
} from './matrixRtc'
import { sdk } from './sdk'
import {
  accountStanding,
  adminPort,
  coturnHostId,
  coturnId,
  coturnInterfaceId,
  coturnMountpoint,
  coturnSecretPath,
  homeserverPort,
  importDumpSubpath,
  mount,
  mountpoint,
  nginxPort,
  postgresDb,
  postgresInitdbArgs,
  postgresMountpoint,
  postgresUser,
  psql,
  sqlLiteral,
} from './utils'

export const main = sdk.setupMain(async ({ effects }) => {
  /**
   * ======================== Setup (optional) ========================
   *
   * In this section, we fetch any resources or run any desired preliminary commands.
   */
  console.info(i18n('Starting Synapse!'))

  // Watched scoped rather than whole-store: the apply-admin-password oneshot
  // below clears pendingAdminPassword, which a whole-store watch would treat
  // as a change and restart on.
  const smtp = await storeJson.read((s) => s.smtp).const(effects)
  if (!smtp) {
    throw new Error('store.json not found')
  }

  let smtpCredentials: T.SmtpValue | null = null
  if (smtp.selection === 'system') {
    smtpCredentials = await sdk.getSystemSmtp(effects).const()
    const customFrom = smtp.value.customFrom
    if (smtpCredentials && customFrom) smtpCredentials.from = customFrom
  } else if (smtp.selection === 'custom') {
    const { from, host, security, username, password } =
      smtp.value.provider.value
    smtpCredentials = {
      from,
      host,
      port: Number(security.value.port),
      username,
      password,
      security: security.selection === 'tls' ? 'tls' : 'starttls',
    }
  }

  // Coturn's public TURN endpoint plus its shared secret. Its single `turn`
  // interface carries the plain `turn:` address (ssl:false) and the
  // edge-terminated `turns:` address (ssl:true) on one domain, each selected by
  // its `ssl` flag. Null until the user gives Coturn a public domain.
  async function resolveTurn() {
    const endpoint = await sdk.host
      .get(effects, { hostId: coturnHostId, packageId: coturnId }, (host) => {
        const iface =
          host &&
          Object.values(host.bindings)
            .flatMap((b) => Object.values(b.interfaces))
            .find((i) => i.id === coturnInterfaceId)
        const hostnames = iface
          ? iface.addressInfo
              .filter({ visibility: 'public', kind: 'domain' })
              .hostnames.filter((h) => h.port != null)
          : []
        const domain = hostnames[0]?.hostname
        if (!domain) return null

        const forDomain = hostnames.filter((h) => h.hostname === domain)
        return {
          domain,
          turnPort: forDomain.find((h) => !h.ssl)?.port ?? null,
          turnsPort: forDomain.find((h) => h.ssl)?.port ?? null,
        }
      })
      .const()
    if (!endpoint) return null

    const secret = await readCoturnSecret()
    if (!secret) return null

    const { domain, turnPort, turnsPort } = endpoint
    return {
      secret,
      uris: [
        ...(turnPort
          ? [
              `turn:${domain}:${turnPort}?transport=udp`,
              `turn:${domain}:${turnPort}?transport=tcp`,
            ]
          : []),
        // Coturn serves TURN over TLS on TCP only.
        ...(turnsPort ? [`turns:${domain}:${turnsPort}?transport=tcp`] : []),
      ],
    }
  }

  // Read through a throwaway container so a missing Coturn can never break
  // Synapse's own daemons, and we only ever see Coturn's `public` volume.
  async function readCoturnSecret() {
    const reader = sdk.SubContainer.of(
      effects,
      { imageId: 'nginx' },
      sdk.Mounts.of().mountDependency({
        dependencyId: coturnId,
        volumeId: 'public',
        subpath: null,
        mountpoint: coturnMountpoint,
        readonly: true,
      }),
      'coturn-secret-read',
    )
    try {
      const { stdout } = await reader.execFail(['cat', coturnSecretPath])
      return stdout.toString().trim() || null
    } catch {
      return null
    } finally {
      await reader.destroy().catch(() => {})
    }
  }

  const turnOn = await storeJson.read((s) => s.turn).const(effects)
  const turn = turnOn ? await resolveTurn() : null
  const coturnStatus = sdk.getStatus(effects, { packageId: coturnId })

  await homeserverYaml.merge(effects, {
    email: smtpCredentials && {
      enable_notifs: true,
      require_transport_security: true,
      force_tls: smtpCredentials.security === 'tls',
      notif_from: smtpCredentials.from,
      smtp_host: smtpCredentials.host,
      smtp_port: smtpCredentials.port,
      smtp_user: smtpCredentials.username,
      smtp_pass: smtpCredentials.password || undefined,
    },
    turn_uris: turn?.uris,
    turn_shared_secret: turn?.secret,
    turn_allow_guests: turn ? false : undefined,
    // Synapse's default blocklist covers 10.0.0.0/8, where a sibling package's push gateway lives.
    ip_range_whitelist: [await sdk.getOsIp(effects)],
  })

  const logLevel = await homeserverLogConfig
    .read((c) => c.root.level)
    .const(effects)

  // Read from homeserver.yaml with const() to ensure service restart if the file changes
  const config = await homeserverYaml.read().const(effects)
  if (!config) {
    throw new Error('homeserver.yaml not found')
  }

  // Synapse reads each appservice registration once at startup. Adding one
  // restarts through the app_service_config_files change above; rewriting an
  // existing one — a reinstalled bridge with new tokens, a changed sender or
  // namespace — changes only the registration file, so each is watched here,
  // or Synapse keeps the old one and rejects the bridge with "as_token was
  // not accepted".
  for (const path of config.app_service_config_files) {
    const id = path.slice(path.lastIndexOf('/') + 1).replace(/\.yaml$/, '')
    await appserviceRegistrationYaml(id).read().const(effects)
  }

  const pendingAdmin = await storeJson
    .read((s) =>
      s.pendingAdminPassword
        ? { username: s.adminUsername, password: s.pendingAdminPassword }
        : null,
    )
    .once()

  const pendingImport = await storeJson.read((s) => s.pendingImport).once()

  const synapseSub = sdk.SubContainer.of(
    effects,
    { imageId: 'synapse' },
    mount,
    'synapse-sub',
  )

  // create and configure nginx container
  const nginxSub = sdk.SubContainer.of(
    effects,
    { imageId: 'nginx' },
    sdk.Mounts.of().mountAssets({
      subpath: 'synapse-admin',
      mountpoint: '/var/www/html',
    }),
    'nginx',
  )

  const nginxRootfs = await nginxSub.rootfs
  const serverWellKnown = `location = /.well-known/matrix/server {
        default_type application/json;
        return 200 '{ "m.server": "${config.server_name}:443" }';
    }`
  const callsOn = await storeJson.read((s) => s.calls).const(effects)
  const media = callsOn ? await readCallMedia(effects).const() : null
  const rtc = media
    ? await prepareMatrixRtc(effects, {
        config,
        media,
        logLevel: logLevel ?? defaultLogLevel,
        synapseRootfs: await synapseSub.rootfs,
        nginxRootfs,
        serverWellKnown,
      })
    : null

  await writeFile(
    `${nginxRootfs}/etc/nginx/conf.d/default.conf`,
    `server {
    listen ${nginxPort} default_server;
    listen [::]:${nginxPort} default_server;
    server_name  _;
    access_log off;

    ${serverWellKnown}

    # Browser clients on another origin — Element Web, Element Call — read
    # this cross-origin, which the spec has servers allow.
    location = /.well-known/matrix/client {
        default_type application/json;
        add_header Access-Control-Allow-Origin '*' always;
        return 200 '{ "m.homeserver": { "base_url": "https://${config.server_name}" } }';
    }
${rtc?.nginxLocations ?? ''}
    location / {
        proxy_pass http://localhost:${homeserverPort};
    }

    location ~* ^(\/_matrix|\/_synapse\/client|\/_synapse\/admin) {
        proxy_pass http://localhost:${homeserverPort};
        client_max_body_size ${config.max_upload_size};
    }

    error_page   500 502 503 504  /50x.html;
    location = /50x.html {
        root   /usr/share/nginx/html;
    }
}
${rtc?.nginxLoopbackServer ?? ''}
server {
    listen       ${adminPort};
    listen       [::]:${adminPort};
    server_name  _;
    access_log off;

    root /var/www/html;
    index index.html index.htm;

    location = /config.json {
        default_type application/json;
        return 200 '{ "restrictBaseUrl": "https://$http_host" }';
    }

    location = /.well-known/matrix/client {
        default_type application/json;
        add_header Access-Control-Allow-Origin '*' always;
        return 200 '{ "m.homeserver": { "base_url": "https://$http_host" } }';
    }

    location ~* ^(\/_matrix|\/_synapse) {
        proxy_pass http://localhost:${homeserverPort};
        client_max_body_size ${config.max_upload_size};
    }

    location / {
        try_files $uri $uri/ =404;
    }

    error_page   500 502 503 504  /50x.html;
    location = /50x.html {
        root   /usr/share/nginx/html;
    }
}`,
  )

  /**
   * ======================== Daemons ========================
   *
   * In this section, we create one or more daemons that define the service runtime.
   *
   * Each daemon defines its own health check, which can optionally be exposed to the user.
   */

  const postgresSub = sdk.SubContainer.of(
    effects,
    { imageId: 'postgres' },
    sdk.Mounts.of().mountVolume({
      volume: sdk.volumes.db,
      subpath: null,
      mountpoint: postgresMountpoint,
      readonly: false,
    }),
    'postgres-sub',
  )

  return sdk.Daemons.of(effects)
    .addOneshot('chown', {
      subcontainer: synapseSub,
      exec: {
        command: [
          'chown',
          '-R',
          '991:991',
          mountpoint,
          ...(rtc ? [matrixRtcConfigPath] : []),
        ],
      },
      requires: [],
    })
    .addDaemon('postgres', {
      subcontainer: postgresSub,
      exec: {
        command: sdk.useEntrypoint([
          '-c',
          'listen_addresses=127.0.0.1',
          '-c',
          'log_checkpoints=off',
        ]),
        env: {
          POSTGRES_USER: postgresUser,
          POSTGRES_PASSWORD: config.database.args.password,
          POSTGRES_DB: postgresDb,
          POSTGRES_INITDB_ARGS: postgresInitdbArgs.join(' '),
        },
      },
      ready: {
        display: i18n('Database'),
        fn: async () => {
          const { exitCode } = await postgresSub.exec([
            'pg_isready',
            '-U',
            postgresUser,
            '-d',
            postgresDb,
            '-h',
            '127.0.0.1',
          ])
          if (exitCode !== 0) {
            return {
              result: 'starting' as const,
              message: i18n('Initializing Postgres'),
            }
          }
          return { result: 'success' as const, message: null }
        },
      },
      requires: [],
    })
    .addOneshot('restore-import', {
      subcontainer: postgresSub,
      exec: {
        fn: async () => {
          if (!pendingImport) return null

          console.info(i18n('Restoring the imported database'))
          await sdk.SubContainer.withTemp(
            effects,
            { imageId: 'postgres' },
            mount,
            'pg-restore',
            (pg) =>
              pg.execFail(
                [
                  'pg_restore',
                  '-h',
                  '127.0.0.1',
                  '-U',
                  postgresUser,
                  '-d',
                  postgresDb,
                  // The dump's owner role doesn't exist here, and its grants
                  // are meaningless against this package's single role.
                  '--no-owner',
                  '--no-acl',
                  // A half-restored database is unrecoverable without manual
                  // surgery; rolling back leaves the next start free to retry.
                  '--single-transaction',
                  `${mountpoint}/${importDumpSubpath}`,
                ],
                {
                  env: { PGPASSWORD: config.database.args.password },
                  // The staged dump's owner and mode are whatever the
                  // operator's copy left behind; root reads it either way.
                  user: 'root',
                  timeout: null,
                },
              ),
          )

          await storeJson.merge(effects, { pendingImport: false })
          return null
        },
      },
      requires: ['chown', 'postgres'],
    })
    .addDaemon('synapse', {
      subcontainer: synapseSub,
      exec: { command: rtc?.synapseCommand ?? ['/start.py'] },
      ready: {
        display: i18n('Homeserver'),
        gracePeriod: 15000,
        fn: () =>
          sdk.healthCheck.checkWebUrl(
            effects,
            `http://localhost:${homeserverPort}/health`,
            {
              successMessage: i18n('Your Synapse homeserver is ready'),
              errorMessage: i18n('Your Synapse homeserver cannot be reached'),
            },
          ),
      },
      requires: ['chown', 'postgres', 'restore-import'],
    })
    .addOneshot('apply-admin-password', {
      subcontainer: synapseSub,
      exec: {
        fn: async (subc) => {
          if (!pendingAdmin) return null

          const dbPassword = config.database.args.password
          const target = `@${pendingAdmin.username}:${config.server_name}`
          const standing = await accountStanding(effects, dbPassword, target)

          // nginx waits on this oneshot, so failing here would take the whole homeserver down
          if (standing && standing !== 'admin') {
            console.warn(
              `[!] ${target} exists but is not an active admin; the queued admin password stays pending until it is`,
            )
            return null
          }

          if (standing) {
            const hash = (
              await subc.execFail([
                'hash_password',
                '-p',
                pendingAdmin.password,
                '-c',
                homeserverConfigPath,
              ])
            ).stdout
              .toString()
              .trim()
            await psql(effects, dbPassword, 'apply-admin-password-update', [
              '-c',
              `UPDATE users SET password_hash = '${sqlLiteral(hash)}' WHERE name = '${sqlLiteral(target)}'`,
            ])
          } else {
            const { exitCode, stdout, stderr } = await subc.exec([
              'register_new_matrix_user',
              '--config',
              homeserverConfigPath,
              `--user=${pendingAdmin.username}`,
              '--password',
              pendingAdmin.password,
              '--admin',
            ])
            if (exitCode !== 0) {
              console.warn(
                `[!] Synapse refused to create ${target}; the queued admin password stays pending: ${stdout.toString()}${stderr.toString()}`,
              )
              return null
            }
          }

          await storeJson.merge(effects, { pendingAdminPassword: null })
          return null
        },
      },
      requires: ['synapse'],
    })
    .addDaemon('nginx', {
      subcontainer: nginxSub,
      exec: { command: sdk.useEntrypoint() },
      ready: {
        display: null,
        fn: () =>
          sdk.healthCheck.checkPortListening(effects, nginxPort, {
            errorMessage: i18n('Web Server is not running'),
            successMessage: i18n('Web Server is running'),
          }),
      },
      requires: ['synapse', 'apply-admin-password'],
    })
    .addHealthCheck('admin-interface', {
      ready: {
        display: i18n('Admin Dashboard'),
        fn: () =>
          sdk.healthCheck.checkWebUrl(
            effects,
            `http://localhost:${adminPort}`,
            {
              successMessage: i18n('Running'),
              errorMessage: i18n('Unreachable'),
            },
          ),
      },
      requires: ['nginx'],
    })
    .addDaemon('livekit', () => rtc?.livekit ?? null)
    .addDaemon('lk-jwt', () => rtc?.lkJwt ?? null)
    .addHealthCheck('calls', () =>
      callsOn ? callsHealth(effects, media) : null,
    )
    .addHealthCheck('turn', () =>
      turnOn
        ? {
            ready: {
              display: i18n('Element Classic Call Relay'),
              fn: async () => {
                const status = turn?.uris.length
                  ? await coturnStatus.once()
                  : null
                const running =
                  status?.desired.main === 'running' && status.started !== null
                return running
                  ? {
                      result: 'success' as const,
                      message: i18n(
                        'Synapse offers Element Classic calls the Coturn relay.',
                      ),
                    }
                  : {
                      result: 'failure' as const,
                      message: i18n(
                        'The Coturn relay is unavailable. Check that Coturn is running, has a public domain and publishes its relay credentials.',
                      ),
                    }
              },
            },
            requires: ['synapse'],
          }
        : null,
    )
})
