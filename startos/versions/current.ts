import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '1.167.1:0',
  releaseNotes: {
    en_US: `**Security:** updated Synapse to 1.167.1, which fixes critical vulnerabilities that let other homeservers forge events and invites, bypass room permissions, and join your users to rooms. Update promptly, especially with federation on.

Also updates the Element X call server and the admin dashboard.

Full notes: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    es_ES: `**Seguridad:** actualiza Synapse a 1.167.1, que corrige vulnerabilidades críticas que permitían a otros servidores falsificar eventos e invitaciones, saltarse los permisos de las salas y unir a sus usuarios a salas. Actualice cuanto antes, sobre todo con la federación activada.

También actualiza el servidor de llamadas de Element X y el panel de administración.

Notas completas: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    de_DE: `**Sicherheit:** aktualisiert Synapse auf 1.167.1 und behebt kritische Schwachstellen, durch die andere Homeserver Ereignisse und Einladungen fälschen, Raumberechtigungen umgehen und Ihre Benutzer Räumen beitreten lassen konnten. Aktualisieren Sie zeitnah, besonders bei aktivierter Föderation.

Aktualisiert außerdem den Anrufserver für Element X und das Admin-Dashboard.

Vollständige Hinweise: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    pl_PL: `**Bezpieczeństwo:** aktualizuje Synapse do 1.167.1, co naprawia krytyczne podatności pozwalające innym serwerom fałszować zdarzenia i zaproszenia, omijać uprawnienia pokoi i dołączać Twoich użytkowników do pokoi. Zaktualizuj jak najszybciej, zwłaszcza przy włączonej federacji.

Aktualizuje też serwer połączeń Element X i panel administracyjny.

Pełne informacje: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    fr_FR: `**Sécurité :** met à jour Synapse vers 1.167.1, qui corrige des vulnérabilités critiques permettant à d'autres serveurs de falsifier des événements et des invitations, de contourner les permissions des salons et de faire rejoindre des salons à vos utilisateurs. Mettez à jour rapidement, surtout avec la fédération activée.

Met aussi à jour le serveur d'appels d'Element X et le tableau de bord d'administration.

Notes complètes : https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
