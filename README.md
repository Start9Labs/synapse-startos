<p align="center">
  <img src="icon.svg" alt="Synapse Logo" width="21%">
</p>

# Synapse on StartOS

> Everything not listed in this document should behave the same as upstream
> Synapse. If a feature, setting, or behavior is not mentioned here, the
> upstream documentation is accurate and fully applicable — see the
> Documentation section of `instructions.md` for links.

[Synapse](https://github.com/element-hq/synapse) is the reference Matrix homeserver. This package bundles its database, an admin dashboard and, when switched on, the call server Element X needs; wires a TURN relay in for Element Classic calls when you install one; and can adopt an existing homeserver — identity, accounts and history — rather than only starting an empty one.

- **Upstream repo:** <https://github.com/element-hq/synapse>
- **Wrapper repo:** <https://github.com/Start9Labs/synapse-startos>

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

Five unmodified upstream images, plus one asset fetched at build time.

| Property      | Value                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Images        | `ghcr.io/element-hq/synapse`, `nginx` (alpine), `postgres` (alpine), `livekit/livekit-server`, `ghcr.io/element-hq/lk-jwt-service` |
| Architectures | x86_64, aarch64                                                                                                                    |

**The admin dashboard is not an image.** The Makefile downloads a pinned Ketesa release and verifies it against a committed SHA-256 before packing it as an asset; nginx then serves those static files. Downloads are cached by release tag, and changes to the Makefile refresh the download and extracted assets. A checksum mismatch fails the build rather than shipping an unverified dashboard.

| Subcontainer         | Purpose                                                        |
| -------------------- | -------------------------------------------------------------- |
| `synapse-sub`        | The homeserver — the one to `attach` to                        |
| `postgres-sub`       | The bundled database, bound to loopback                        |
| `nginx`              | Serves both interfaces and proxies the Matrix API              |
| `gen-config`         | Temporary; the install-time `synapse generate`                 |
| `pg-restore`         | Temporary; restores a staged import                            |
| `coturn-secret-read` | Temporary; reads Coturn's shared secret through its own mount  |
| `livekit-sub`        | LiveKit, the call media server; only with a local call backend |
| `lk-jwt-sub`         | lk-jwt-service, the call authorization service; likewise       |

Three oneshots bracket the daemons: `chown` hands `/data` to Synapse's uid, `restore-import` replays a staged database dump, and `apply-admin-password` applies a queued password once the homeserver answers.

**nginx is what the outside world reaches, not Synapse.** Its server blocks are generated into the container's root filesystem at every start — so they track the current upload limit and cannot drift — and they serve the two `.well-known/matrix` documents Matrix federation and client discovery depend on — the client one with `Access-Control-Allow-Origin: *`, so a browser client on another origin can read it. Synapse's own port is never published.

**The local Element X backend starts only when calls are enabled and Call Media has an exported, matching port.** Element Call uses a LiveKit SFU and an authorization service that turns a Matrix login into a LiveKit token:

- **LiveKit** listens for signalling and its API on loopback 7880, reached only through nginx at `/livekit/sfu/` on the Homeserver interface's domain, and carries media on the Call Media port — ICE over UDP and over TCP on the same number, published as the **Call Media** interface. It advertises up to one IPv4 and one global IPv6 address from those enabled on the Call Media interface, preferring public addresses to private ones. It cannot advertise a different port from the one it listens on. `room.auto_create` is off, so only the authorization service opens call rooms. Its config is rendered into the subcontainer's root filesystem at every start.
- **lk-jwt-service** listens on loopback 8090, reached at `/livekit/jwt/` by clients and by Synapse, and runs as an appservice of this homeserver: Synapse forwards `/_matrix/client/*/rtc/livekit/*` to it after authenticating the caller, and it checks room membership before issuing a token. The package sets `LIVEKIT_REMOTE_CAN_PUBLISH_HOMESERVERS=*` so joined users whose token requests arrive over federation can publish even if their homeserver has no call server. The direct legacy token endpoints grant publishing only to local users. It also receives LiveKit's participant webhooks, so a caller whose app crashes is taken out of the call — on the VM test, about 80 seconds after the connection dropped. It keeps those pending leave events in memory, with no Redis, so one held across a restart of the service lapses to Element Call's own hour-long timer.
- **lk-jwt-service only reaches LiveKit, and checks OpenID tokens, through the public URL it hands to clients** (`wss://<server name>/livekit/sfu`, and the federation API at `https://<server name>`). Rather than depend on the router looping the box's own public address back, its subcontainer resolves the server name to loopback, where nginx runs a third server block for that name on 443 with a certificate from StartOS, and the StartOS root CA is added to the image's trust store. Its client-server calls go straight to Synapse on 8008.

## Volume and Data Layout

Two volumes.

| Volume | Mount Point                      | Purpose                                                                                                                                                                                  |
| ------ | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main` | `/data` (synapse)                | `homeserver.yaml`, the signing key, `media_store/`, appservice registrations, the call authorization service's registration under `rtc/`, `store.json`, and the import staging directory |
| `db`   | `/var/lib/postgresql` (postgres) | The PostgreSQL data directory                                                                                                                                                            |

**The signing key on the `main` volume is the server's identity.** Losing it means other homeservers no longer recognise this one as the same server, and there is no way to regenerate it — federation history, room membership, and every user's identity are all tied to it.

`import/` on that volume is a staging area rather than live data — see [Import Existing Homeserver](#actions).

## File Models

Six models. Only two are ordinary configuration; the rest exist for specific jobs.

| File                      | Format | Modelled                | Written by                                    |
| ------------------------- | ------ | ----------------------- | --------------------------------------------- |
| `homeserver.yaml`         | YAML   | Yes — `FileHelper.yaml` | Install, every init, `main`, and most actions |
| `homeserver.log.config`   | YAML   | Yes                     | Every init, and the Config action             |
| `store.json`              | JSON   | Yes — `FileHelper.json` | Install, every init, and several actions      |
| `appservices/<id>.yaml`   | YAML   | Yes, one per appservice | The appservice actions                        |
| `rtc/lk-jwt-service.yaml` | YAML   | Yes                     | The first init that finds it missing          |
| `import/homeserver.yaml`  | YAML   | Read-only               | You, when staging an import                   |

`rtc/lk-jwt-service.yaml` is the call authorization service's appservice registration, read by Synapse and by the service itself, which takes only its two tokens from it. Its `url` is null, since the service wants no event traffic; its user namespace is a non-exclusive `.*`, because it keeps each caller's scheduled leave event alive on that caller's behalf; and it carries the MSC4502 membership scope and the MSC4512 `rtc/livekit` proxy prefix. It lives outside `appservices/` and uses the reserved ID `start9:lk-jwt-service`, which the Register Appservice action cannot create. LiveKit's API key and secret are in `store.json`, minted by the first init that lacks them.

`import/homeserver.yaml` is read strictly: a file missing `server_name`, `macaroon_secret_key` or `form_secret` fails the import rather than defaulting one, since a fresh macaroon key would log out every user of the imported server. The error names the key at fault. An `old_signing_keys:` with nothing but comments beneath it, as `synapse generate` writes it, reads as no old keys.

Within `homeserver.yaml`:

**Enforced** — rewritten whenever the package writes: the whole database block (the bundled PostgreSQL on loopback), the listeners, the media store and pid paths, telemetry off, the key-server warning suppressed, and `log_config`. With federation off the listener serves `client` and `openid` — the endpoint a service holding a client's OpenID token, such as the call authorization service, confirms the client against; `federation` already includes it.

**The connection pool is sized, not inherited.** `cp_min`/`cp_max` are pinned to 5/10, matching the upstream playbook. Left unset they fall through to Twisted's own class defaults of 3/5, which is nothing Synapse chose — and since every query runs in that pool, it is the only threadpool a monolith has.

**`log_config` is enforced rather than defaulted, and the distinction matters.** `synapse generate` writes its own `<server_name>.log.config` and points at that, which is a perfectly valid string — so a `.catch()` default would never fire, the package's log config would never be read, and the Config action's log level would be writing a file Synapse ignores.

**Generated once** — the signing key path, form secret, macaroon secret, and registration shared secret, all written by `synapse generate` at install or carried over by an import.

**Derived** — `turn_uris` and `turn_shared_secret`, rendered by `main` from the Coturn dependency. Absent when Coturn has no public domain yet, which Synapse reads as "advertise no relay" rather than as an error. `ip_range_whitelist`, rendered by `main` as the container bridge gateway, so Synapse can post push notifications to a push gateway running in another package on this server (Element Web's); Synapse's own blocklist covers the whole private range and would otherwise drop them silently.

**Runtime overlay** — when the local call backend is available, Synapse reads `/etc/synapse-matrix-rtc.yaml` after `homeserver.yaml`. The overlay is regenerated in Synapse's root filesystem, not persisted on the volume. It adds the following settings without overwriting the operator's saved rate limits or appservice list:

| Key                                     | Value                                                                                                              | Why                                                                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `matrix_rtc.transports`                 | `m.livekit` and `livekit`, both at `wss://<server name>/livekit/sfu`; `livekit` also carries `livekit_service_url` | Element X 26.11 reads only the `livekit` entry, and uses the authorization service URL on it; `m.livekit` is the stable form, whose tokens come through Synapse |
| `matrix_rtc.advertise_msc4195_stable`   | `true`                                                                                                             | lk-jwt-service serves the stable MSC4195 endpoints; Synapse advertises `org.matrix.msc4195.stable` itself only when no appservice proxies them                  |
| `experimental_features.msc4143_enabled` | `true`                                                                                                             | Serves `/_matrix/client/unstable/org.matrix.msc4143/rtc/transports`, the only transports path Element X and Element Call ask                                    |
| `experimental_features.msc4512_enabled` | `true`                                                                                                             | Forwards `/rtc/livekit` requests to the authorization service                                                                                                   |
| `experimental_features.msc4502_enabled` | `true`                                                                                                             | Lets the authorization service check that a caller is in the room                                                                                               |
| `experimental_features.msc4075_enabled` | `true`                                                                                                             | Adds the push rules that make a call ring                                                                                                                       |
| `max_event_delay_duration`              | `24h`                                                                                                              | Turns on delayed events, which take a crashed caller out of a call; delegated to the authorization service the delay is an hour                                 |
| `rc_delayed_event_mgmt`                 | 1/s, burst 20                                                                                                      | Each participant refreshes its scheduled leave event every few seconds; Synapse's burst is 5                                                                    |
| `rc_message`                            | at least 0.5/s, burst 30                                                                                           | Calls exchange encryption keys in bursts. Turning calls off restores the saved limits, including custom values at or below the floor                            |
| `app_service_config_files`              | saved list plus `/data/rtc/lk-jwt-service.yaml`                                                                    | Registers the authorization service alongside operator-managed appservices                                                                                      |

**Sized to the machine** — `caches.cache_autotuning`, defaulted to a quarter of system RAM and clamped between 1 and 2 GiB. Synapse evicts on whole-process allocated memory rather than cache size, so the threshold has to clear real usage; the clamp keeps it from being unreachable on a large machine, where an uncapped fraction would mean the guard never fires at all.

**Overridden defaults** — four keys where this package ships a value Synapse does not. Each is a starting point rather than an assertion: the Settings action that exposes it writes whatever you choose, and the form footnotes Synapse's own value beside it.

| Key                                   | Synapse default | Packaged value   | Why                                                                             |
| ------------------------------------- | --------------- | ---------------- | ------------------------------------------------------------------------------- |
| `max_image_pixels`                    | `32M`           | `64M`            | Phone cameras shoot 48-50 MP; above the limit an image gets no thumbnail at all |
| `thumbnail_sizes`                     | up to 800x600   | up to 1920x1440  | A 3x-DPI phone display upscales the 800x600 and shows it soft                   |
| `caches.sync_response_cache_duration` | `2m`            | `5m`             | Mobile clients drop and re-issue the same `/sync` constantly                    |
| `limit_remote_rooms`                  | off             | on, complexity 5 | One join to a huge public room can swamp a home server; written at install only |

`remote_media_download_per_second` and `remote_media_download_burst_count` are deliberately **not** overridden. They belong to Rate Limits, whose Normal preset means "write nothing, upstream applies" — so the raised value lives in that action's Relaxed preset instead of in the package default.

**A new thumbnail size only affects images uploaded after it is set.** Sizes are generated at upload; the exception is On Demand, which generates any size on request and is the only way an image already on disk gains one.

**Yours** — everything the seven Settings actions expose, plus anything you add by hand that the schema does not declare.

## Dependencies

One, optional, and only while you have switched Element Classic Call Relay on. It serves Element Classic's peer-to-peer calls only; Element Call ignores the homeserver's TURN settings, and Element X calls go through the bundled LiveKit instead.

| Dependency | Kind      | Health checks |
| ---------- | --------- | ------------- |
| `coturn`   | `running` | **none**      |

**No health check is declared, deliberately.** Coturn's own `TURN Server` check fails until you attach a public domain to it, and naming it here would leave Synapse showing a permanently unmet dependency even though Synapse serves fine without relay. Synapse's own Element Classic Call Relay check says whether a relay is offered instead (see [Health Checks](#health-checks)).

The shared secret is read through a throwaway container that mounts only Coturn's `public` volume read-only — so a missing or broken Coturn can never take Synapse's own daemons down, and Coturn's private data stays out of view.

## Network Access and Interfaces

Two interfaces, on separate hosts so they can carry separate domains, and a third for the local call backend.

| Interface       | Id           | Type | Port                              | Description                                                                |
| --------------- | ------------ | ---- | --------------------------------- | -------------------------------------------------------------------------- |
| Homeserver      | `homeserver` | api  | 80                                | Your Matrix homeserver instance                                            |
| Admin Dashboard | `admin`      | ui   | 8080                              | The synapse-admin web dashboard                                            |
| Call Media      | `rtc-media`  | api  | 7881, 17881 or 27881; UDP and TCP | LiveKit's media; only while calls are on and one of those ports is granted |

None is masked.

**Call Media requires the same internal and external port**, for both TCP and UDP. Init reuses a matching StartOS reservation, preserving its port and address choices across restarts and the calls toggle. Without one, it tries 7881, 17881 and 27881, releasing remapped assignments before the interface pass. LiveKit uses the exported binding's port. If none matches, Synapse does not advertise a local call backend. Free one candidate, then turn Element X Calls off and back on to retry. The public IPv4 address is off until enabled; the interface can also publish a global IPv6 address. StartOS's reachability check only tests TCP. Call signalling and token requests ride the Homeserver interface's domain at `/livekit/sfu/` and `/livekit/jwt/`.

**The homeserver interface is the one that matters for federation**, and the domain you attach to it has to match the server name you chose — that pairing is what other homeservers verify. The `.well-known/matrix/server` and `.well-known/matrix/client` documents are served from it automatically.

Synapse answers the MSC4195 LiveKit token endpoints itself only when no appservice takes them. When the local backend is available, lk-jwt-service is that appservice and issues tokens for the bundled LiveKit. Otherwise Synapse issues tokens only for calls hosted by other homeservers, which needs federation. Coturn provides TURN relay for Element Classic's direct calls, not a MatrixRTC backend.

**Port 8448 is deliberately not bound.** Federation rides 443 through the always-on `.well-known/matrix/server` delegation nginx serves, so the dedicated federation port would only ever catch peers holding a cached "no delegation" result — a one-hour window that arises only when importing a homeserver whose old host published none. Adding it back would mean a third interface and a router forward for every user, to cover a case the import procedure already closes.

## Installation and First-Run Flow

Install generates a Synapse configuration under a **placeholder server name** and raises a `critical` task to replace it. The task comes back whenever the chosen name is not one of the Homeserver interface's domains, and keeps Synapse from starting until that same domain is added back. The placeholder is also the marker for "this homeserver has never been claimed", which is what the import action checks.

An existing homeserver named `startos.internal` can still start while that bridge address is enabled. That name is not eligible for setup or import and does not support public Matrix discovery or federation.

Two mutually exclusive paths from there, and **both are only available before the first start**:

1. **Set Server Address/URL** — claim a fresh homeserver under the domain you will run it on, then complete the critical Set Admin Password task it raises.
2. **Import Existing Homeserver** — adopt a homeserver you run elsewhere, keeping its users, logins and history.

**The server name is permanent.** Matrix identity is `@user:server-name`, so changing it later orphans every account and every federated room; that is why both actions are `only-stopped`, why Set Server Address/URL refuses any other domain once a name is set, and why import disables itself with an explanation.

## Actions

Fifteen actions in five groups.

### Setup — Set Server Address/URL, Import Existing Homeserver

Both run only while the service is stopped, and both are effectively one-time.

- **Set Server Address/URL** is hidden — its task is what surfaces it. It offers the domains added to the Homeserver interface, never the bridge name `startos.internal`, and writes the server name and public base URL. The form preselects no address, so the permanent name is always a deliberate choice. Once a name is set it accepts only that name, fails on any other, and its warning names the server.
- **Import Existing Homeserver** adopts a staged homeserver: its configuration, signing key, database and media. **It cannot be undone**, and it replaces the empty homeserver created at install.
  - **Staging happens on the volume, by you**, before running it — the action reads what it finds under `import/`.
  - **The media store is rsynced to its final home rather than staged twice**, because it is far too large to copy through a staging directory.
  - **The database is not restored by the action.** `pg_restore` needs the PostgreSQL daemon, which an action cannot run — so the action queues the work and the `restore-import` oneshot does it on the next start, inside a single transaction so a failure rolls back cleanly and the next start retries.
  - The action **hides itself** once the homeserver has a real server name, the same as Set Server Address/URL. It is only ever reachable before the first start: the critical `set-server-name` task keeps the service from starting until a real name is set, so there is never a populated homeserver to import over.

### Accounts — Set Admin Password, Get Access Token

- **Set Admin Password** works whether or not the service is running: the password is queued in `store.json` and applied by a oneshot once the homeserver answers. Once an admin password exists — after the action has run once, or after an import — its form warns that the action generates a fresh password, restarts the homeserver, and the old password stops working. The first run, from the install task, shows no warning; `store.json`'s `adminPasswordSet` tracks which case applies, and an install from before it existed counts as set.
  - **It sets the account its form names**, filled in with the one it last set — `store.json`'s `adminUsername`, `admin` before the first run. An active admin of that name gets the new password; a name no account has is registered as an admin. Any other account — deactivated, or not an admin — is left alone, and the package never promotes or reactivates a user itself. While the database is up, the action looks the account up first: it fails on such an account without writing anything, and its result says when the name is new. While the database is down, the oneshot makes the same checks at the next start: such an account leaves the password pending, with a warning logged on every start until the account is an active admin again. A name Synapse refuses to register, such as one an appservice reserves, is logged and left pending the same way. The oneshot does not fail in either case: nginx waits on it, so failing would take the whole homeserver offline.
- **Get Access Token** returns a token for an account, and needs the service running.

### Settings — Config, Federation, Media, Registration, Rate Limits, Discoverability, Email/SMTP

Seven forms over `homeserver.yaml`, all available whether or not the service is running, all applied by the restart they trigger.

- **Config** holds what is left once the rest were split out: Element X calls, the Element Classic call relay, presence, link previews, notification content, admin contact and log level. **Element X Calls** is off on a fresh install and turned on by an update where Element Classic Call Relay is on. It requests the Call Media interface and the local backend; without a matching port, the health check reports the conflict and the backend stays off. **Element Classic Call Relay** is the Coturn toggle, unchanged apart from its name. Log Level controls Synapse's loggers, and LiveKit and lk-jwt-service log at the same level; new installs default to Warning, and existing log levels are retained. nginx access logging is disabled on both interfaces, so Info records each request through Synapse rather than duplicating it through nginx. PostgreSQL checkpoint logging is disabled. nginx errors and other database diagnostics remain independent of Synapse's Log Level.
- **Federation** governs which other homeservers yours will talk to — the on/off switch, the domain whitelist, and large-room protection. Turning federation off removes the `federation` listener resource, leaving `client` and `openid` so an OpenID token can still be checked, and writes an empty domain whitelist.
- **Media** governs files: upload limit, the largest image that still gets a thumbnail, which thumbnail sizes are prepared, and how long other servers' media is kept. Three of its defaults depart from Synapse's — see [File Models](#file-models).
- **Registration** governs whether new accounts can be created, which rooms they land in, and whether guests may look around.
- **Rate Limits** tunes Synapse's throttles, including `rc_profile` for profile lookups. Normal and Relaxed leave that limit to Synapse; Custom reads and writes its sustained rate and burst. Its Custom preset also carries `remote_media_download_per_second` and its burst — bytes rather than counts, and applied per requester, so they throttle one person's media fetching without touching anyone else's. While the local Element X backend is active, the runtime overlay holds Sending Messages at no less than 0.5/s with a burst of 30. The action always shows the saved limit, not the temporary floor.
- **Discoverability** controls how visible the server and its rooms are to the wider network. Public writes an allow-all `room_list_publication_rules` rule so room moderators can publish rooms; Private writes a deny-all rule; Normal removes the key, leaving Synapse's default of denying new publications. Custom exposes **Allow Publishing to the Room List** and replaces any per-user or per-room publication policy with one allow-all or deny-all rule on save. Its toggle is on only for the package's allow-all rule; other policies display as off. **Allow Searching the Room List** governs the whole list: disabling it returns an empty directory and blocks publishing, even when publication rules allow it. In Custom, **Only Share Profiles Within Shared Rooms** requires **Require Sign-in to View Profiles**; the action rejects the invalid combination before writing configuration.
- **Email/SMTP** takes StartOS's system SMTP, your own server, or disabled. Email notifications and transport security are enforced on where the rest of that block is yours. The selected connection security sets `email.force_tls`: TLS uses implicit TLS; STARTTLS upgrades the SMTP connection.

### App Services — Register Appservice, List Appservices, Delete Appservice

Appservices are how bridges and bots attach to a homeserver. Each is a registration file on the `main` volume with a pair of tokens.

- **The URL is optional.** Left empty, the registration carries `url: null` and Synapse pushes the appservice nothing — right for a bot that only sends with its token. IDs are letters, digits, dots, dashes and underscores, since each names a file under `appservices/`.
- **Deleting one revokes that bridge's access**; the bridge stops working until it is registered again. The form preselects no appservice.
- **These are also driven by other packages.** A dependent calls this package's exported helper, which mounts Synapse's volume read-only, compares the tokens, and raises a `critical` Register Appservice task here when they do not match. So a Register Appservice task you did not create yourself is a bridge asking to be connected.
- **The call authorization service's registration is not one of them.** It lives under `rtc/`, so these actions neither list nor delete it.

## Tasks

Three tasks: two for fresh-server setup, and one requested by dependent bridges.

| Task                   | Severity   | Raised when                                                                   | Cleared when                                       |
| ---------------------- | ---------- | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Set Server Address/URL | `critical` | No server name is set, or its domain is missing from the Homeserver interface | The name is set and its domain is on the interface |
| Set Admin Password     | `critical` | Set Server Address/URL completes                                              | The action runs                                    |
| Register Appservice    | `critical` | A dependent package's tokens don't match its registration                     | The action runs                                    |

The setup tasks block startup until the homeserver has an identity and a queued admin password. Register Appservice is raised by another package and re-raises whenever that package's tokens stop matching.

## Health Checks

Four checks, and the chain is strict — each daemon waits on the one before it.

| Check             | Displayed         | Method                           |
| ----------------- | ----------------- | -------------------------------- |
| `postgres`        | "Database"        | `pg_isready`                     |
| `synapse`         | "Homeserver"      | The homeserver's internal port   |
| `nginx`           | Hidden            | The proxy is listening           |
| `admin-interface` | "Admin Dashboard" | An HTTP request to the dashboard |

A service stuck starting is waiting further down the chain than the check you are reading — nginx waits on Synapse and on the queued-password oneshot, and Synapse waits on the database and on any pending import.

Element X Calls has one visible check whenever enabled and two hidden checks when its daemons start:

| Check     | Displayed         | Method                                                                                                     |
| --------- | ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `livekit` | Hidden            | Successful HTTP status from LiveKit's `/` on loopback 7880                                                 |
| `lk-jwt`  | Hidden            | Successful HTTP status from lk-jwt-service's `/healthz`; waits on `livekit`                                |
| `calls`   | "Element X Calls" | Checks the media binding, then independently probes both daemons and checks the advertised media addresses |

**Element X Calls reports a missing matching port or names an unready daemon.** With no public media address and a public Homeserver interface, it fails asking for a public IPv4, whatever private addresses are enabled. Otherwise it fails and lists the candidates if more than one public address of the same family is enabled, since a public IPv4 is not a guaranteed fallback for IPv6-only callers. On a server whose Homeserver interface has no public address, it looks for a tie among private IPv4 addresses, or among global IPv6 addresses if there is no IPv4, and otherwise reports private-only media as disabled. It does not verify that routers or firewalls pass traffic to the advertised address.

While Element Classic Call Relay is on, `turn` waits for Synapse and succeeds when the homeserver has relay settings and Coturn is running. It does not probe the relay over the internet.

A homeserver that is green but not federating is almost always the server name and the attached domain disagreeing, or the `.well-known` documents not being reachable at the domain other servers look them up on. Neither shows up as a failed check here.

## Backups and Restore

- **`db` is dumped, not copied** — a logical `pg_dump`, authenticating with the password out of `homeserver.yaml`.
- **Fresh installs and restores both initialize PostgreSQL with UTF-8 and the C locale.** A restore runs the s9pk stored in the backup. If an older backup restores with `incorrect collation`, keep Synapse stopped and restore a logical dump into a UTF-8 database created from `template0` with `LC_COLLATE 'C' LC_CTYPE 'C'` and the same owner. Keep the original database until the recovered homeserver is verified.
- **`main` keeps local uploads and their thumbnails**, the signing key, `homeserver.yaml`, appservice registrations, the call authorization service's registration and `store.json`, with LiveKit's API key.
- **`import/` is excluded.** A staged migration is input to the import action, not homeserver data.
- **Cached originals are backed up with their database rows.** In Synapse 1.167.0, a restored database row prevents re-downloading a missing `remote_content/` file, and a stored link preview can still refer to a `url_cache/` file. Only `remote_thumbnail/` and `url_cache_thumbnails/` are excluded under `media_store/`. Synapse regenerates missing thumbnails from the originals on request within its current image size limit.

**This backup contains the signing key**, which is the server's identity — treat it accordingly. Clients keep their accounts and history after restore.

## Limitations and Differences

1. **The server name is permanent.** Both setup actions are stopped-only, Set Server Address/URL refuses any other domain once a name is set, and import refuses once a real name is set. Removing the name's domain from the Homeserver interface blocks Synapse from starting until it is added back.
2. **Importing cannot be undone** and replaces the homeserver created at install.
3. **A staged import's database is restored on the next start**, not by the action itself.
4. **`import/` is never backed up.**
5. **Synapse's own port is not published** — nginx serves both interfaces and proxies to it.
6. **The admin dashboard is a pinned, checksummed static build**, not an upstream image, and it updates only when this package does.
7. **TURN is advertised only when Coturn has a public domain.** Until then no relay is offered, and the Element Classic Call Relay check fails.
8. **The Coturn dependency declares no health check**, so a Coturn that is up but not yet publicly reachable will not block Synapse.
9. **The nginx configuration is regenerated every start** and is not editable. So is LiveKit's.
10. **Element X calls carry no TURN relay.** Media goes from each client straight to LiveKit's one forwarded port, over UDP or, failing that, TCP — which works from home networks and mobile data, but not from a network that lets out nothing but HTTPS. Coturn does not fill that gap: it serves Element Classic only.
11. **IPv4 calls over the internet need a public IPv4 that forwards the Call Media port, UDP and TCP, to the server.** Behind carrier-grade NAT the home router cannot provide one; a StartTunnel gateway can, since its IPv4 forwards cover both protocols — enable Call Media's public IPv4 on that gateway instead, and open the port in the VPS provider's own firewall if it has one.
12. **LiveKit advertises one IPv4.** With a public IPv4 published, local IPv4 clients connect through the router's loopback (NAT hairpinning). Without one, the advertised IPv4 is the one private address left enabled on Call Media — the LAN's, or a StartTunnel gateway's for devices on that VPN.
13. **Element X and Element Classic cannot call each other.** Element X uses Element Call only; Element Classic's one-to-one calls are peer-to-peer.

---

## Quick Reference for AI Consumers

```yaml
package_id: synapse
image: ghcr.io/element-hq/synapse # plus nginx, postgres, livekit/livekit-server and ghcr.io/element-hq/lk-jwt-service
architectures:
  - x86_64
  - aarch64
subcontainers:
  - synapse-sub # the homeserver; the one to attach to
  - postgres-sub # bundled database, loopback only
  - nginx # serves both interfaces, proxies the Matrix API and the call backend
  - gen-config # temporary; install-time synapse generate
  - pg-restore # temporary; restores a staged import
  - coturn-secret-read # temporary; reads Coturn's shared secret
  - livekit-sub # call media server; when the local call backend is available
  - lk-jwt-sub # call authorization service; likewise
volumes:
  main: /data (synapse)
  db: /var/lib/postgresql (postgres)
file_models:
  - /data/homeserver.yaml
  - /data/homeserver.log.config
  - /data/store.json # also LiveKit's API key and secret
  - /data/appservices/<id>.yaml
  - /data/rtc/lk-jwt-service.yaml # call authorization service's appservice registration
startos_managed_env_vars:
  - SYNAPSE_SERVER_NAME # gen-config only
  - SYNAPSE_REPORT_STATS # gen-config only
  - SYNAPSE_CONFIG_DIR # gen-config only
  - PGPASSWORD # pg-restore only
  - LIVEKIT_* # lk-jwt-sub only
dependencies:
  - coturn # optional, running, no health checks; only while Element Classic Call Relay is on
interfaces:
  homeserver: { type: api, port: 80 } # also /livekit/sfu/ and /livekit/jwt/ when the local call backend is available
  admin: { type: ui, port: 8080 }
  rtc-media: { type: api, port: 7881 | 17881 | 27881, protocols: [udp, tcp] } # only while Element X Calls is on; external port matches
actions:
  - set-server-name # Setup; only-stopped, hidden (surfaced by its task); refuses a different name once set
  - import-homeserver # Setup; only-stopped, self-hiding once claimed
  - set-admin-password # Accounts
  - get-access-token # Accounts; only-running
  - config # Settings
  - federation # Settings
  - media # Settings
  - registration # Settings
  - rate-limits # Settings
  - discoverability # Settings
  - manage-smtp # Settings; displayed "Email/SMTP"
  - register-appservice # App Services; also driven by dependent packages
  - list-appservices # App Services
  - delete-appservice # App Services
tasks:
  - { action: set-server-name, severity: critical } # while no name is set or its domain is missing
  - { action: set-admin-password, severity: critical }
  - { action: register-appservice, severity: critical } # raised by dependents
health_checks:
  - postgres # displayed "Database"
  - synapse # displayed "Homeserver"
  - nginx # hidden
  - admin-interface # displayed "Admin Dashboard"
  - livekit # hidden; when the local call backend is available
  - lk-jwt # hidden; likewise
  - calls # displayed "Element X Calls"; whenever enabled
  - turn # displayed "Element Classic Call Relay"; only while that toggle is on
```
