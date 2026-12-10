# Synapse

## Documentation

- [Synapse operator documentation](https://element-hq.github.io/synapse/latest) — upstream admin guide covering configuration, federation, modules, and tuning.
- [Element documentation](https://docs.element.io/latest/) — guides for the Element client you'll most likely use to connect.

## What you get on StartOS

- A **Matrix homeserver** (Synapse) exposed as the **Homeserver** interface — the endpoint your Matrix client connects to.
- An **Admin Dashboard** interface running Ketesa (a Synapse-admin variant) for managing users, rooms, and federation.
- A bundled PostgreSQL sidecar; you do not configure a database.
- A call server for voice and video calls in Element X, switched on from the **Config** action. Turning it on adds a **Call Media** interface when a matching port is available.

## Getting set up

Fresh-server setup presents two required steps in sequence: choose the server address, then create the admin account. Complete both before starting Synapse.

1. Add a public clearnet domain to the Homeserver interface. This is the domain your users will see in their Matrix IDs (e.g. `@you:matrix.example.com`).
2. Run the **Choose the permanent address/URL of your Synapse Matrix server** task and pick the domain. **This choice is permanent** — it can never be changed, so choose carefully. If that domain is ever removed from the Homeserver interface, StartOS asks for the address again and Synapse won't start until you add the same domain back; any other domain is refused.
3. Run the **Create a root admin user for your Synapse Matrix homeserver** task. Keep the username `admin` or enter your own; a random password is generated and shown once — copy and save it before dismissing. If you lose it, run the **Set Admin Password** action later to set a new one.
4. Start Synapse. On first start, the admin user is created with that password.

> Already running Matrix somewhere else? Stop after step 1 and follow **Importing an existing homeserver** below, which takes the place of steps 2 through 4.

## Importing an existing homeserver

You can move a Matrix homeserver you run elsewhere onto StartOS without anyone losing their account, their logged-in sessions, or their history. Import **in place of the Set Server Address/URL task**, before you start Synapse for the first time — once this homeserver has an address of its own there is nothing to import into, and the action disappears from the Setup group.

You will need shell access to your StartOS server and to the machine the old homeserver runs on.

**1. A few days ahead, make the old server publish its address delegation.** Other homeservers find yours by fetching `https://<your-domain>/.well-known/matrix/server`. If your current server doesn't answer that, every server that talks to it has instead learned to connect on port 8448 — and remembers. Publishing the delegation now, while DNS still points at the old machine, teaches them the address your StartOS server will serve on, so nothing breaks when you move.

Check first:

```
curl -s https://<your-domain>/.well-known/matrix/server
```

If that returns `{"m.server": "<your-domain>:443"}`, you're done — skip to step 2. If it 404s, set `serve_server_wellknown: true` in the old server's `homeserver.yaml` and restart it. If your reverse proxy handles that path itself rather than passing it to Synapse, add it there instead, returning exactly that JSON with `Content-Type: application/json`.

Leave it running for at least a day before you migrate. Other servers cache the answer for about 24 hours, so this is what buys you a cutover with no federation gap.

**2. Optionally purge old cached copies.** On the old server, compare local uploads with cached files from other servers:

```
du -sh media_store/local_content media_store/remote_content
```

If the remote cache is large, use Synapse's cache purge before the database dump to remove old cached files and their database records together. Skip this step if you need cached files that the original homeserver may no longer serve.

```
curl -X POST -H "Authorization: Bearer <admin-token>" \
  'https://<old-server>/_synapse/admin/v1/purge_media_cache?before_ts=<unix-ms>'
```

**3. Stop the old homeserver and dump its database.** The dump has to be in PostgreSQL's custom format:

```
pg_dump -Fc -U <db-user> <db-name> > synapse.dump
```

**4. Add the old server's domain to the Homeserver interface.** It has to match byte for byte — every imported user ID ends in it. Point its DNS at your StartOS server and issue a certificate for it as you would for any other domain.

**5. Copy the old server's files onto the volume.** On your StartOS server, everything goes under:

```
/media/startos/data/package-data/volumes/synapse/data/main/
```

Place four things there:

| Path                     | What                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `import/homeserver.yaml` | The old server's `homeserver.yaml`                                                      |
| `import/synapse.dump`    | The dump from step 3                                                                    |
| `import/signing.key`     | The old server's `<server-name>.signing.key`                                            |
| `media_store/`           | The contents of the old server's `media_store` — copied straight in, not into `import/` |

**6. Run the Import Existing Homeserver action.** It checks the staged files, adopts the old server's address and secrets, and tells you what is missing if anything is.

**7. Start Synapse.** The database is restored on this first start. On a large homeserver that takes a while and the service will sit in **Starting** throughout — watch the logs. If the restore fails it rolls back cleanly, so you can fix the cause and start again.

**8. Sign in and check, then clear out `import/`.** Everyone's existing accounts and passwords work; nobody is logged out. Once you're satisfied, delete the `import/` directory — the database dump is dead weight from then on.

Two things worth knowing:

- The upstream database is very likely on an older PostgreSQL than the one shipped here. That direction is fine; a dump from a newer PostgreSQL than this package ships is not.
- If you skipped step 1, federation still recovers on its own — other servers re-check your address roughly an hour after the move — but events sent to you in the meantime arrive late.

## Using Synapse

### Connecting a client

Open a Matrix client and use the address you set during setup as your homeserver URL. Recommended clients: [Element](https://element.io), [Element X](https://element.io/app-for-productivity), [SchildiChat](https://schildi.chat), [FluffyChat](https://fluffychat.im).

### Admin Dashboard

The **Admin Dashboard** interface opens Ketesa. Log in with the admin credentials from setup. Create user accounts under the **Users** tab; the **Rooms** and **Federation** tabs cover the other day-to-day admin work. Avoid promoting regular users to server administrators.

### Actions

- **Set Admin Password** — generate a new password for an administrator account. Use it to rotate the password or recover if you've lost it. Give it the account's username — the one it last set is filled in — or a username no one has yet to create another administrator; while Synapse is running, the result tells you when the username is new. It replaces that account's password and restarts Synapse to apply the new one; if the service is stopped, the password is applied the next time you start it. It never sets the password of an account that is deactivated or not an administrator: while Synapse is running it says so straight away, and while it is stopped the new password is not applied until you make that account an administrator again from the Admin Dashboard, signed in with one of your existing admin accounts.
- **Config** — Element X calls, the call relay for Element Classic, presence, link previews, notification content, admin contact, and the log level for Synapse and its call server. Warning is the default for a new server; Info records requests when troubleshooting. The proxy does not duplicate request logs, and routine database checkpoint messages are suppressed. Proxy errors and other database diagnostics are still logged independently of this setting.
- **Federation** — whether your server talks to other homeservers, which ones, and how large a room it will join.
- **Media** — upload limit, how large an image can be and still get a thumbnail, which thumbnail sizes are prepared, and how long other servers' files are kept.
- **Registration** — who may create an account, which rooms they join automatically, and whether guests may look around.
- **Import Existing Homeserver** — adopt a homeserver you run elsewhere. See above; only available before the first start.
- **Rate Limits** — how fast people may send messages, look up profiles, join rooms, invite others and sign in. Pick Normal or Relaxed; pick Custom if you want to set any of them yourself.
- **Discoverability** — what someone without an account can find out about your server. Pick Private, Normal or Public; pick Custom to decide each setting.
- **Email/SMTP** — email notifications, using either your StartOS system SMTP settings or custom credentials. Match **Connection Security** to your provider: **TLS** uses port 465; **STARTTLS** upgrades the connection on the selected port.
- **Get Access Token** — return a Matrix access token for a given username and password; useful for programmatic access. The service must be running.
- **Register / List / Delete Appservice** — manage Matrix bridges (appservices). Create the user accounts a bridge needs from the **Users** tab of the Admin Dashboard. Leave **Appservice URL** empty for a bot that only sends messages and never needs to hear from the homeserver.

### Federation

Federation is off by default. Turn it on through the **Federation** action, optionally restricting it to a whitelist of allowed server domains. With federation on, your client's **Explore Public Rooms** can join rooms hosted on other Matrix servers (e.g. `#room:matrix.example.com`).

Other homeservers reach yours over the **Homeserver** interface on port 443. Your server publishes an address delegation telling them to use it, so there is no second port to open and nothing extra to forward.

If you publish the **Homeserver** interface through StartTunnel to keep your home IP private, send Synapse's outbound traffic through that tunnel too. Requests Synapse makes itself, to other homeservers and for remote media and link previews, otherwise leave through your home router, so those servers see your home IP. If you use the tunnel for another reason, such as a port your router can't forward, there is nothing to change.

### Letting other people sign up

The **Registration** action has three settings for who may sign up.

**Disabled** is the default and is right for most servers — you create accounts yourself from the **Users** tab of the Admin Dashboard.

**Invite Only** lets people register themselves, but only with a token you give them. Create tokens under **Registration Tokens** in the Admin Dashboard, where you can cap how many times each one may be used and give it an expiry date. Your invitee signs up through their normal Matrix client and pastes the token as the last step. Revoking a token stops any further signups with it.

**Open** lets anyone on the internet who can reach your server create an account. Expect spam and abuse accounts; on a home server there is rarely a good reason to choose it.

The same action sets which rooms a new account joins automatically — give the full alias, like `#welcome:matrix.example.com` — and whether guests may look around without an account, which is off and should almost always stay off.

### Staying out of trouble with very large rooms

Joining a huge public room makes your server download and keep its whole history, which on home hardware can take hours and fill the disk. **Large Room Protection** in the **Federation** action refuses joins above a size you choose.

The limit is a "complexity" number — roughly the room's size in units of 500 events, so 1 is a small room and 20 is a fairly large one. A new server starts at 5, enough for most community rooms while refusing the largest public ones; Synapse's own default of 1 turns away plenty of ordinary rooms. It only applies the first time someone here joins a given room, and you as the admin are exempt: you can always join a room yourself and everyone else can then follow you in.

If a large room is already slowing your server down, delete it from the **Rooms** tab of the Admin Dashboard, which also deletes its history from your server. If that fails — which happens when your server's copy of the room is missing events it needs to remove your members from it — delete it again with **Force purge even if local users are still in the room** turned on. Your members' apps may keep showing the room until they leave it.

### Voice and video calls

Element X and Element Classic make calls in different ways, and cannot call each other. Set up the one your users have — or both.

**Element X** — one-to-one and group calls go through a call server that runs alongside Synapse. Turn on **Element X Calls** in the **Config** action. **Call Media** uses port **7881**, or **17881** or **27881** if another service already has it, even for calls on your local network. If StartOS cannot assign any of those ports without remapping it, local hosting stays off and the **Element X Calls** check explains what to do: free one, then turn **Element X Calls** off and back on. For calls with anyone elsewhere, such as on mobile data:

1. Open **Call Media** and enable its public IPv4 address.
2. Forward the port **Call Media** shows to the same port on your server, for both **TCP and UDP**. StartOS's port check only tests TCP, so it can report the port open while UDP is still blocked.

The **Element X Calls** check shows whether the call backend is ready and whether it advertises a public media address. It does not verify the router forward. A public IPv6 address can serve clients with IPv6 without an IPv4 forward. Calls can use at most one IPv4 and one global IPv6 address. If the check lists several public addresses of one family, leave only the one callers should use enabled on **Call Media**. If your homeserver has no public domain, so calls stay private, leave one private IPv4 enabled (or one global IPv6 if there is no IPv4): your home network's address for local callers, or your StartTunnel gateway's address for callers on that VPN. Calls cannot get out of networks that allow only web browsing, such as some workplace and hotel Wi-Fi.

If your internet provider gives your home no public IPv4 of its own (carrier-grade NAT), your router cannot forward the port. Enable the Call Media interface's public IPv4 on a [StartTunnel](https://docs.start9.com/start-tunnel/) gateway instead and forward the port there; StartTunnel forwards carry both TCP and UDP.

While the local Element X call backend is active, Synapse applies at least the message rate calls need. Turning calls off restores the limit saved under **Sending Messages** in **Rate Limits**.

**Element Classic** and other older clients call directly between the two devices, which fails when both ends sit behind NAT or a strict firewall. Turning on **Element Classic Call Relay** in the **Config** action makes Synapse offer them a relay to fall back on. The relay is the separate **Coturn** service — install and start it, and give it a public domain of its own, as its own instructions describe. Until you do, these calls still work wherever a direct connection is possible, and the **Element Classic Call Relay** check reports that the relay is unavailable. Element X does not use Coturn.

With federation enabled, Element Call and other MatrixRTC clients can also join calls hosted by another homeserver.

### Link previews and notification privacy

Two settings in the **Config** action decide how much your server does on your behalf.

**Link Previews** is off to begin with. Turn it on and a title, summary and thumbnail appear under links posted in chat. Your server fetches the page to build that, which means the site sees one request from your server rather than one from each person who saw the link. Your server will not follow links into private address ranges or to itself, so the fetcher cannot be pointed at anything else running on your network.

**Message Text in Notifications** is on. It puts the message itself in the push notification instead of just who sent it and where. Turn it off if you would rather nothing showed on a locked screen. Encrypted messages never include their text either way — only that something arrived.

### Who can find your server

By default a stranger can learn a certain amount about your homeserver without having an account on it — which public rooms it hosts, and, once they can see a room, who is in it.

The **Discoverability** action collapses that into one choice. **Private** stops your room list being published or searched, keeps the people-search to your own server, and hides display names and avatars from anyone who is not signed in and does not already share a room. **Public** does the opposite, and is what you want if you are running rooms you would like strangers to find and join. **Normal** leaves Synapse's own settings, which sit between the two.

**Public** also lets room moderators publish their rooms to the room list from their Matrix client. **Private** and **Normal** do not allow new publications. Publishing a room lists it for discovery; it does not change who may join it.

**Custom** exposes all eleven settings individually. **Allow Publishing to the Room List** lets room moderators list their rooms. **Allow Searching the Room List** must also be on: turning it off empties the entire list and blocks publishing, not just searching. Saving Custom replaces any manually configured per-user or per-room publication rules with a single allow or deny rule; the publishing toggle is on only for the package's allow-all rule.

The other setting most people go looking for is **Search All Local Users** — without it, searching for someone only finds people you already share a room with, which is rarely what you want on a small server where everyone knows each other.

To enable **Only Share Profiles Within Shared Rooms**, also enable **Require Sign-in to View Profiles**. The action rejects the combination without sign-in, which Synapse cannot start with.

### When people hit rate limits

Synapse deliberately slows anyone down who sends, joins, invites or signs in too fast. The stock settings assume a server open to strangers, and they are easy to trip: inviting a dozen people at once, or running a bot, will hit them.

The **Rate Limits** action has two ready-made choices. **Normal** is Synapse's own. **Relaxed** raises sending and joining to the values Start9 runs on its own server, and lifts the download limit described below. It is usually the right pick for a server among people you know.

If none of those fit, **Custom** exposes every limit individually, starting from Synapse's values. Each has a _per second_ rate and a _burst_ — the burst is how many are allowed in quick succession before the slower sustained rate takes over.

**Profile Lookups** controls how quickly clients may fetch profiles. In Custom, set its sustained rate and burst; the allowance applies per signed-in user, or per client IP address for requests without authentication. Normal and Relaxed use Synapse's own profile-lookup limits.

**Downloading Files from Other Servers** is the odd one out, and the one worth knowing about. It is measured in bytes rather than counts, and it applies to each person separately: someone scrolling back through a room full of other servers' photos spends their own allowance and is then slowed to a crawl, while everyone else is unaffected. Synapse allows 87 KB/s once the first 500 MB is spent, which a photo-heavy room reaches easily; Relaxed raises it to 1 MB/s.

### Pictures that will not load

Nearly always this is the client, not the server, and clearing that device's cache fixes it — in Element, **Settings → Help & About → Clear cache and reload**. A client that failed to fetch an image once will keep showing the failure from its own cache long after the cause is gone, so try this before changing anything on the server.

If it is every image on every device, or every image from one particular person, the **Media** action is where to look:

- **Largest Image to Thumbnail** is the usual culprit for "some photos never appear". Above this size Synapse prepares no thumbnail at all, and the client is left fetching the full original or showing nothing. Current phone cameras take 48-50 megapixel photos in their ordinary mode, which is past what Synapse allows on its own; this package raises the limit, and you can raise it further.
- **Thumbnails** decides which sizes are prepared. If images look soft rather than missing, this is why — a high-resolution phone screen given only a small thumbnail stretches it. **On Demand** always produces an exact fit, at the cost of processing each request and storing every size that gets asked for.

Changing these settings does not replace thumbnails already on disk. **On Demand** can generate new thumbnails for images already on your server.

### Keeping disk use down

**Remote Media Retention** in the **Media** action limits how long Synapse keeps cached files from other homeservers. Leave it empty to keep them indefinitely. If Synapse purges a file, it can download it again only if the original homeserver still serves it.

### Encryption and key backup

Matrix end-to-end encryption keys live on your devices. If you sign out everywhere without a backup you lose the ability to decrypt past messages. In your client's security settings:

- **Set up cross-signing** so device-to-device verification carries across all your sessions.
- **Set up Secure Backup** — your client encrypts your room keys and stores them on your Synapse server, unlocked with a Security Key or Security Phrase that you must save somewhere safe.

StartOS backups include your encrypted message history, the server's keys and configuration, and original media files, including cached copies from other homeservers and link-preview images. Thumbnails for cached files and previews are recreated on request after a restore if the originals fit your current image size limit. Make a fresh backup after updating to version 1.167.0:1. Older backups keep their original restore code, which can leave the restored homeserver unable to start.
