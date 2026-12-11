import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '1.167.0:2',
  releaseNotes: {
    en_US: `**Security:** updates the Element X call server with fixes for security issues that a caller could trigger, including denial of service. Calls work as before.

Full notes: https://github.com/livekit/livekit/releases/tag/v1.14.0 and https://github.com/element-hq/lk-jwt-service/releases/tag/v0.10.1`,
    es_ES: `**Seguridad:** actualiza el servidor de llamadas de Element X con correcciones de problemas de seguridad que un interlocutor podía provocar, incluida la denegación de servicio. Las llamadas funcionan igual que antes.

Notas completas: https://github.com/livekit/livekit/releases/tag/v1.14.0 y https://github.com/element-hq/lk-jwt-service/releases/tag/v0.10.1`,
    de_DE: `**Sicherheit:** aktualisiert den Anrufserver für Element X mit Korrekturen für Sicherheitsprobleme, die ein Anrufer auslösen konnte, darunter Denial of Service. Anrufe funktionieren wie bisher.

Vollständige Hinweise: https://github.com/livekit/livekit/releases/tag/v1.14.0 und https://github.com/element-hq/lk-jwt-service/releases/tag/v0.10.1`,
    pl_PL: `**Bezpieczeństwo:** aktualizuje serwer połączeń Element X o poprawki problemów bezpieczeństwa, które mógł wywołać rozmówca, w tym odmowy usługi. Połączenia działają jak dotąd.

Pełne informacje: https://github.com/livekit/livekit/releases/tag/v1.14.0 oraz https://github.com/element-hq/lk-jwt-service/releases/tag/v0.10.1`,
    fr_FR: `**Sécurité :** met à jour le serveur d'appels d'Element X avec des correctifs de problèmes de sécurité qu'un appelant pouvait déclencher, dont le déni de service. Les appels fonctionnent comme avant.

Notes complètes : https://github.com/livekit/livekit/releases/tag/v1.14.0 et https://github.com/element-hq/lk-jwt-service/releases/tag/v0.10.1`,
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
