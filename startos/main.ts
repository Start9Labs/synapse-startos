import { T, utils } from '@start9labs/start-sdk'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { appserviceRegistrationYaml } from './fileModels/appserviceRegistration.yaml'
import { homeserverLogConfig } from './fileModels/homeserver.log.config'
import { homeserverYaml } from './fileModels/homeserver.yml'
import { lkJwtRegistrationYaml } from './fileModels/lkJwtRegistration.yaml'
import { storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import { homeserverHostId } from './interfaces'
import { sdk } from './sdk'
import {
  accountStanding,
  adminPort,
  callsDelayedEventMgmt,
  callsMessageLimit,
  lkJwtPathPrefix,
  lkJwtPort,
  lkJwtRegistrationMountpoint,
  lkJwtRegistrationSubpath,
  livekitPathPrefix,
  livekitPort,
  renderLivekitConfig,
  rtcMediaHostId,
  rtcMediaPort,
  rtcNginxLocations,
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

  const turn = (await storeJson.read((s) => s.turn).const(effects))
    ? await resolveTurn()
    : null

  // Element X calls: LiveKit plus its authorization service, both reached on
  // the Homeserver interface's own domain. Null while calls are off.
  const serverName = await homeserverYaml
    .read((h) => h.server_name)
    .const(effects)
  if (!serverName) {
    throw new Error('homeserver.yaml not found')
  }
  const rtc = (await storeJson.read((s) => s.calls).const(effects))
    ? await resolveRtc(serverName)
    : null

  async function resolveRtc(serverName: string) {
    const keys = await storeJson
      .read((s) =>
        s.livekitKey && s.livekitSecret
          ? { key: s.livekitKey, secret: s.livekitSecret }
          : null,
      )
      .const(effects)
    if (!keys) throw new Error('LiveKit API key missing from store.json')

    // LiveKit advertises one IPv4 and one IPv6 address for media, replacing
    // the container's own. The published public IPv4 when there is one, else
    // the LAN IPv4 so calls still work at home; a global IPv6 when the server
    // has one. Read off the binding rather than the interface, which is a
    // view that can blink.
    const media = await sdk.host
      .getOwn(effects, rtcMediaHostId, (host) => {
        if (!host) return null
        const addresses = utils
          .filledAddress(host, {
            hostId: rtcMediaHostId,
            internalPort: rtcMediaPort,
            username: null,
            scheme: null,
            sslScheme: null,
            suffix: '',
          })
          .nonLocal.filter({ exclude: { kind: 'plugin' } })
        const ips = (filter: {
          kind: 'ipv4' | 'ipv6'
          visibility?: 'public' | 'private'
        }) => addresses.filter(filter).hostnames.map((h) => h.hostname)
        const publicV4 = ips({ kind: 'ipv4', visibility: 'public' })[0] ?? null
        return {
          publicV4,
          v4:
            publicV4 ?? ips({ kind: 'ipv4', visibility: 'private' })[0] ?? null,
          // Global unicast only (2000::/3); StartOS forwards no other v6 to
          // the container.
          v6: ips({ kind: 'ipv6' }).find((h) => /^[23]/.test(h)) ?? null,
        }
      })
      .const()

    // lk-jwt-service reaches LiveKit, and checks OpenID tokens, only through
    // the public URL it hands to clients. Inside the container that name
    // points at loopback, where nginx serves it with a certificate chaining
    // to the StartOS root CA, which lk-jwt-service is given to trust.
    const loopbackCert = (
      await sdk.getSslCertificate(effects, [serverName]).const()
    ).join('')
    const loopbackKey = await sdk.getSslKey(effects, {
      hostnames: [serverName],
    })
    const rootCa = await sdk.getRootCa(effects)

    return { ...keys, media, loopbackCert, loopbackKey, rootCa }
  }

  const rtcUrl = `wss://${serverName}${livekitPathPrefix}`
  const rtcServiceUrl = `https://${serverName}${lkJwtPathPrefix}`
  const lkJwtRegistrationPath = `${mountpoint}/${lkJwtRegistrationSubpath}`
  const callsConfig = await homeserverYaml
    .read((h) => ({
      rcMessage: h.rc_message,
      appServiceFiles: h.app_service_config_files,
    }))
    .once()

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
    // Everything Element X calls need from Synapse, and none of it while calls
    // are off. Clients ask the unstable transports endpoint (msc4143); the
    // `livekit` entry carries the authorization service URL today's clients
    // use, and `m.livekit` the stable form later ones will, whose token
    // requests Synapse forwards to the same service (msc4512) after it checks
    // membership (msc4502). msc4075 adds the push rules that make a call ring.
    matrix_rtc: rtc
      ? {
          transports: [
            { type: 'm.livekit', url: rtcUrl },
            {
              type: 'livekit',
              url: rtcUrl,
              livekit_service_url: rtcServiceUrl,
            },
          ],
        }
      : undefined,
    experimental_features: {
      msc4143_enabled: rtc ? true : undefined,
      msc4502_enabled: rtc ? true : undefined,
      msc4512_enabled: rtc ? true : undefined,
      msc4075_enabled: rtc ? true : undefined,
    },
    // A call member schedules its own leave event, kept alive while it is in
    // the call, so a crashed client drops out on its own. Delegated to the
    // authorization service, the delay is an hour.
    max_event_delay_duration: rtc ? '24h' : undefined,
    rc_delayed_event_mgmt: rtc ? callsDelayedEventMgmt : undefined,
    rc_message: callsMessageLimit(callsConfig?.rcMessage, !!rtc),
    app_service_config_files: [
      ...(callsConfig?.appServiceFiles ?? []).filter(
        (f) => f !== lkJwtRegistrationPath,
      ),
      ...(rtc ? [lkJwtRegistrationPath] : []),
    ],
  })

  // Synapse reads its log config once at startup, so the level only takes
  // effect on a restart — which this const watch is what triggers. The call
  // services log at the same level.
  const logLevel = await homeserverLogConfig
    .read((c) => c.root.level)
    .const(effects)
  const rtcLogLevel = (
    { DEBUG: 'debug', INFO: 'info', WARNING: 'warn', ERROR: 'error' } as const
  )[logLevel ?? 'WARNING']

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
    if (path === lkJwtRegistrationPath) continue
    const id = path.slice(path.lastIndexOf('/') + 1).replace(/\.yaml$/, '')
    await appserviceRegistrationYaml(id).read().const(effects)
  }
  // The call authorization service's registration is read the same way, by
  // Synapse and by the service itself.
  if (rtc) await lkJwtRegistrationYaml.read().const(effects)

  const pendingAdmin = await storeJson
    .read((s) =>
      s.pendingAdminPassword
        ? { username: s.adminUsername, password: s.pendingAdminPassword }
        : null,
    )
    .once()

  const pendingImport = await storeJson.read((s) => s.pendingImport).once()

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
  if (rtc) {
    await mkdir(`${nginxRootfs}/etc/nginx/rtc`, { recursive: true })
    await writeFile(
      `${nginxRootfs}/etc/nginx/rtc/loopback.crt`,
      rtc.loopbackCert,
    )
    await writeFile(
      `${nginxRootfs}/etc/nginx/rtc/loopback.key`,
      rtc.loopbackKey,
      {
        mode: 0o600,
      },
    )
  }
  const serverWellKnown = `location = /.well-known/matrix/server {
        default_type application/json;
        return 200 '{ "m.server": "${config.server_name}:443" }';
    }`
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
${rtc ? rtcNginxLocations({ withJwt: true }) : ''}
    location / {
        proxy_pass http://localhost:8008;
    }

    location ~* ^(\/_matrix|\/_synapse\/client|\/_synapse\/admin) {
        proxy_pass http://localhost:8008;
        client_max_body_size ${config.max_upload_size};
    }

    error_page   500 502 503 504  /50x.html;
    location = /50x.html {
        root   /usr/share/nginx/html;
    }
}
${
  rtc
    ? `
# The homeserver's own domain, served on loopback for lk-jwt-service alone: it
# creates call rooms on LiveKit and checks OpenID tokens only through the
# public URL, and its subcontainer resolves that name here.
server {
    listen 127.0.0.1:443 ssl;
    listen [::1]:443 ssl;
    server_name ${config.server_name};
    access_log off;

    ssl_certificate     /etc/nginx/rtc/loopback.crt;
    ssl_certificate_key /etc/nginx/rtc/loopback.key;

    ${serverWellKnown}
${rtcNginxLocations({ withJwt: false })}
    location /_matrix {
        proxy_pass http://localhost:${homeserverPort};
    }
}
`
    : ''
}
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

  const synapseSub = sdk.SubContainer.of(
    effects,
    { imageId: 'synapse' },
    mount,
    'synapse-sub',
  )

  // Call backend subcontainers, created only while calls are on. Both configs
  // are rebuilt from code on every start, so they live in the rootfs rather
  // than on a volume.
  const livekitSub = rtc
    ? sdk.SubContainer.of(
        effects,
        { imageId: 'livekit' },
        sdk.Mounts.of(),
        'livekit-sub',
      )
    : null
  if (rtc && livekitSub) {
    await writeFile(
      `${await livekitSub.rootfs}/etc/livekit.yaml`,
      renderLivekitConfig({
        key: rtc.key,
        secret: rtc.secret,
        v4: rtc.media?.v4 ?? null,
        v6: rtc.media?.v6 ?? null,
        logLevel: rtcLogLevel,
      }),
      { mode: 0o600 },
    )
  }

  const lkJwtSub = rtc
    ? sdk.SubContainer.of(
        effects,
        { imageId: 'lk-jwt-service' },
        sdk.Mounts.of().mountVolume({
          volumeId: 'main',
          subpath: lkJwtRegistrationSubpath.slice(
            0,
            lkJwtRegistrationSubpath.lastIndexOf('/'),
          ),
          mountpoint: lkJwtRegistrationMountpoint,
          readonly: true,
        }),
        'lk-jwt-sub',
      )
    : null
  if (rtc && lkJwtSub) {
    const rootfs = await lkJwtSub.rootfs
    // The homeserver's own name, pointed at the loopback server nginx runs
    // for it, and the StartOS root CA its certificate chains to, added to the
    // image's trust store.
    await writeFile(
      `${rootfs}/etc/hosts`,
      `127.0.0.1 localhost\n::1 localhost\n127.0.0.1 ${serverName}\n::1 ${serverName}\n`,
    )
    const bundle = `${rootfs}/etc/ssl/certs/ca-certificates.crt`
    const systemCas = await readFile(bundle, 'utf8').catch(() => '')
    if (!systemCas.includes(rtc.rootCa.trim())) {
      await writeFile(bundle, `${systemCas.trimEnd()}\n${rtc.rootCa.trim()}\n`)
    }
  }

  // Whether the homeserver has a public address, for the media address check
  // below. Followed rather than watched, so a change does not restart Synapse.
  const homeserverPublic = sdk.host.getOwn(
    effects,
    homeserverHostId,
    (host) =>
      !!host &&
      Object.values(host.bindings).some((b) =>
        Object.values(b.interfaces).some(
          (i) => i.addressInfo.public.hostnames.length > 0,
        ),
      ),
  )
  // Readiness probes for the call backend, used by its hidden daemons and by
  // the `calls` check. LiveKit's `/` answers 200 once it has published its
  // node stats, which it refreshes every two seconds.
  const livekitReady = () =>
    sdk.healthCheck.checkWebUrl(effects, `http://127.0.0.1:${livekitPort}/`, {
      successMessage: i18n('The call media server is ready'),
      errorMessage: i18n('The call media server is not ready'),
    })
  const lkJwtReady = () =>
    sdk.healthCheck.checkWebUrl(
      effects,
      `http://127.0.0.1:${lkJwtPort}/healthz`,
      {
        successMessage: i18n('The call authorization service is ready'),
        errorMessage: i18n('The call authorization service is not ready'),
      },
    )

  let homeserverIsPublic = (await homeserverPublic.once()) ?? false
  homeserverPublic.onChange((next) => {
    homeserverIsPublic = !!next
    return { cancel: false }
  })

  const postgresSub = sdk.SubContainer.of(
    effects,
    { imageId: 'postgres' },
    sdk.Mounts.of().mountVolume({
      volumeId: 'db',
      subpath: null,
      mountpoint: '/var/lib/postgresql',
      readonly: false,
    }),
    'postgres-sub',
  )

  return sdk.Daemons.of(effects)
    .addOneshot('chown', {
      subcontainer: synapseSub,
      exec: { command: ['chown', '-R', '991:991', '/data'] },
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
          POSTGRES_INITDB_ARGS: '--encoding=UTF8 --locale=C',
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
      exec: { command: ['/start.py'] },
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
                '/data/homeserver.yaml',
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
              '/data/homeserver.yaml',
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
    .addDaemon('livekit', () =>
      rtc && livekitSub
        ? {
            subcontainer: livekitSub,
            exec: {
              command: sdk.useEntrypoint(['--config', '/etc/livekit.yaml']),
            },
            // Hidden, like lk-jwt's: the `calls` check is the one row the
            // user sees for Element X Calls.
            ready: { display: null, fn: livekitReady },
            requires: [],
          }
        : null,
    )
    .addDaemon('lk-jwt', () =>
      rtc && lkJwtSub
        ? {
            subcontainer: lkJwtSub,
            exec: {
              command: ['/lk-jwt-service'],
              env: {
                // What clients connect to, and also how this service reaches
                // LiveKit's API: the public URL, resolved to loopback above.
                LIVEKIT_URL: rtcUrl,
                LIVEKIT_KEY: rtc.key,
                LIVEKIT_SECRET: rtc.secret,
                LIVEKIT_JWT_BIND: `127.0.0.1:${lkJwtPort}`,
                // Callers from this homeserver may start a call. Naming only
                // this one also makes the service check room membership on
                // its older endpoints.
                LIVEKIT_FULL_ACCESS_HOMESERVERS: serverName,
                LIVEKIT_HS_SERVER_NAME: serverName,
                LIVEKIT_AS_REGISTRATION_FILE: `${lkJwtRegistrationMountpoint}/${lkJwtRegistrationSubpath.slice(lkJwtRegistrationSubpath.lastIndexOf('/') + 1)}`,
                // Membership checks and delayed-event calls go straight to
                // Synapse.
                LIVEKIT_CS_API_URL_OVERRIDES: `${serverName}=http://127.0.0.1:${homeserverPort}`,
                LIVEKIT_LOG_LEVEL: rtcLogLevel,
              },
            },
            ready: { display: null, fn: lkJwtReady },
            requires: ['livekit'],
          }
        : null,
    )
    .addHealthCheck('calls', () =>
      rtc
        ? {
            ready: {
              // Element X Calls as one row: either half of the call backend
              // not answering, else whether calls can reach past the local
              // network. Waits on both daemons to start, then re-probes them
              // on every run, so one that stops answering later shows here.
              display: i18n('Element X Calls'),
              trigger: sdk.trigger.statusTrigger(30_000, {
                starting: 5_000,
                failure: 5_000,
              }),
              fn: async () => {
                for (const probe of [livekitReady, lkJwtReady]) {
                  const res = await probe()
                  if (res.result !== 'success') return res
                }
                return rtc.media?.publicV4
                  ? {
                      result: 'success' as const,
                      message: i18n(
                        'Calls advertise the published public IPv4 of the Call Media interface.',
                      ),
                    }
                  : homeserverIsPublic
                    ? {
                        result: 'failure' as const,
                        message: i18n(
                          'Calls reach only your local network. For calls over the internet, enable a public IPv4 address on the "Call Media" interface and forward its port, TCP and UDP.',
                        ),
                      }
                    : {
                        result: 'disabled' as const,
                        message: i18n(
                          'No public IPv4 published. Calls reach only your local network.',
                        ),
                      }
              },
            },
            requires: ['livekit', 'lk-jwt'],
          }
        : null,
    )
})
