import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '1.167.0:0',
  releaseNotes: {
    en_US: `Updated Synapse to 1.167.0.

- With federation enabled, Element Call and other MatrixRTC clients can join calls hosted by other homeservers.
- Fixes errors when viewing the state or members of a room after rejecting its invite, and stops rooms being forgotten while an invite to them is still pending.
- Fixes disappearing messages stopping for good after a message is removed early by a retention policy.

Full notes: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    es_ES: `Actualiza Synapse a 1.167.0.

- Con la federación activada, Element Call y otros clientes MatrixRTC pueden unirse a llamadas alojadas por otros servidores.
- Corrige errores al ver el estado o los miembros de una sala tras rechazar su invitación, y evita que se olviden salas con una invitación aún pendiente.
- Corrige que los mensajes efímeros dejen de caducar para siempre después de que una política de retención elimine un mensaje antes de tiempo.

Notas completas: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    de_DE: `Aktualisiert Synapse auf 1.167.0.

- Bei aktivierter Föderation können Element Call und andere MatrixRTC-Clients Anrufen beitreten, die von anderen Homeservern bereitgestellt werden.
- Behebt Fehler beim Anzeigen des Status oder der Mitglieder eines Raums nach dem Ablehnen seiner Einladung und verhindert, dass Räume mit noch offener Einladung vergessen werden.
- Behebt, dass selbstlöschende Nachrichten dauerhaft nicht mehr ablaufen, nachdem eine Aufbewahrungsrichtlinie eine Nachricht vorzeitig entfernt hat.

Vollständige Hinweise: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    pl_PL: `Aktualizuje Synapse do 1.167.0.

- Po włączeniu federacji Element Call i inne klienty MatrixRTC mogą dołączać do połączeń hostowanych przez inne serwery.
- Naprawia błędy przy wyświetlaniu stanu lub członków pokoju po odrzuceniu zaproszenia do niego i zapobiega zapominaniu pokoi, do których zaproszenie wciąż oczekuje.
- Naprawia trwałe zatrzymanie wygasania znikających wiadomości po tym, jak polityka przechowywania usunie wiadomość przed czasem.

Pełne informacje: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    fr_FR: `Met à jour Synapse vers 1.167.0.

- Avec la fédération activée, Element Call et les autres clients MatrixRTC peuvent rejoindre des appels hébergés par d'autres serveurs.
- Corrige des erreurs lors de l'affichage de l'état ou des membres d'un salon après le refus de son invitation, et empêche d'oublier un salon dont l'invitation est encore en attente.
- Corrige l'arrêt définitif de l'expiration des messages éphémères après qu'une politique de rétention a supprimé un message en avance.

Notes complètes : https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
