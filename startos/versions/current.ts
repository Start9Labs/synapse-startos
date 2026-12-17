import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '1.167.1:1',
  releaseNotes: {
    en_US:
      'Set Server Address/URL offers only the domains you have added to the Homeserver interface.',
    es_ES:
      'Establecer dirección/URL del servidor ofrece solo los dominios que ha añadido a la interfaz Homeserver.',
    de_DE:
      'Serveradresse/URL festlegen bietet nur die Domains an, die Sie der Homeserver-Schnittstelle hinzugefügt haben.',
    pl_PL:
      'Ustaw adres/URL serwera proponuje tylko domeny dodane do interfejsu Homeserver.',
    fr_FR:
      "Définir l'adresse/URL du serveur ne propose que les domaines que vous avez ajoutés à l'interface Homeserver.",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
