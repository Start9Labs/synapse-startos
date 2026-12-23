# AGENTS.md

This is a StartOS service-package repository — it builds a `.s9pk` for StartOS.

Develop it inside a StartOS packaging workspace created by `start-cli s9pk init-workspace`,
which provides the packaging guide and agent context one level up. If you're reading this in a
bare clone with no workspace, the full guide is at <https://docs.start9.com/packaging>.

## This repo

- **`sdk.host.getOwn` takes the host id, not the interface id.** `startos/interfaces.ts` exports both; an interface id resolves to nothing, silently.
- **Keep the import paths in `utils.ts` volume-relative** and prefix them for whoever reads them: `sdk.volumes.main.subpath()` for the JS runtime, `mountpoint` (`/data`) inside a subcontainer. A path from the wrong side fails silently or at Synapse startup.
- **Don't add a `.catch()` to `fileModels/importedHomeserver.yml.ts` or soften `log_config` from its `z.literal`**, don't bind 8448, don't fold `restore-import` back into the import action, and don't drop either `cache_autotuning` bound. Each looks like a simplification; `README.md` says what each one breaks.
- **Other packages import this repo's code** — `ensureAppserviceRegistration` and its `AppserviceParams` from `startos/public.ts`, the host and interface ids from `startos/interfaces.ts`, and `manifest` — and `register-appservice`'s input is filled by their tasks. Renaming any of them breaks a dependent.
