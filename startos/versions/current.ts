import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '1.167.1:0',
  releaseNotes: {
    en_US: `**Security:** updated Synapse to 1.167.1, which fixes critical vulnerabilities that let other homeservers forge events and invites, bypass room permissions, and join your users to rooms. Update promptly, especially with federation on.

Also updates the Element X call server and the admin dashboard. People on other homeservers can still join your Element X calls to watch and listen, but speak through their own homeserver's call server.

Full notes: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    es_ES: `**Seguridad:** actualiza Synapse a 1.167.1, que corrige vulnerabilidades críticas que permitían a otros servidores falsificar eventos e invitaciones, saltarse los permisos de las salas y unir a sus usuarios a salas. Actualice cuanto antes, sobre todo con la federación activada.

También actualiza el servidor de llamadas de Element X y el panel de administración. Las personas de otros servidores pueden seguir uniéndose a sus llamadas de Element X para ver y escuchar, pero hablan a través del servidor de llamadas de su propio servidor.

Notas completas: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    de_DE: `**Sicherheit:** aktualisiert Synapse auf 1.167.1 und behebt kritische Schwachstellen, durch die andere Homeserver Ereignisse und Einladungen fälschen, Raumberechtigungen umgehen und Ihre Benutzer Räumen beitreten lassen konnten. Aktualisieren Sie zeitnah, besonders bei aktivierter Föderation.

Aktualisiert außerdem den Anrufserver für Element X und das Admin-Dashboard. Personen anderer Homeserver können Ihren Element-X-Anrufen weiterhin zum Sehen und Hören beitreten, sprechen aber über den Anrufserver ihres eigenen Homeservers.

Vollständige Hinweise: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    pl_PL: `**Bezpieczeństwo:** aktualizuje Synapse do 1.167.1, co naprawia krytyczne podatności pozwalające innym serwerom fałszować zdarzenia i zaproszenia, omijać uprawnienia pokoi i dołączać Twoich użytkowników do pokoi. Zaktualizuj jak najszybciej, zwłaszcza przy włączonej federacji.

Aktualizuje też serwer połączeń Element X i panel administracyjny. Osoby z innych serwerów nadal mogą dołączać do Twoich połączeń Element X, aby oglądać i słuchać, ale mówią przez serwer połączeń własnego serwera.

Pełne informacje: https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
    fr_FR: `**Sécurité :** met à jour Synapse vers 1.167.1, qui corrige des vulnérabilités critiques permettant à d'autres serveurs de falsifier des événements et des invitations, de contourner les permissions des salons et de faire rejoindre des salons à vos utilisateurs. Mettez à jour rapidement, surtout avec la fédération activée.

Met aussi à jour le serveur d'appels d'Element X et le tableau de bord d'administration. Les personnes d'autres serveurs peuvent toujours rejoindre vos appels Element X pour voir et écouter, mais parlent via le serveur d'appels de leur propre serveur.

Notes complètes : https://github.com/element-hq/synapse/blob/v1.167.1/CHANGES.md`,
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
