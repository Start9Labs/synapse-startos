import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'
import {
  clientResourceNames,
  homeserverYaml,
} from '../fileModels/homeserver.yml'
import { storeJson } from '../fileModels/store.json'

export const v_1_167_0_1 = VersionInfo.of({
  version: '1.167.0:1',
  releaseNotes: {
    en_US: `**Create a new backup after updating.** This version fixes the database locale on restore. Older backups keep their original restore code.

Adds voice and video calls for Element X.

- New: **Element X Calls** in the Config action runs the call server Element X needs for one-to-one and group calls. It is on if the Coturn relay setting was on, and off otherwise. For calls over the internet, enable a public IPv4 address on **Call Media** and forward the port it shows, TCP and UDP.
- The Coturn relay setting is now called **Element Classic Call Relay**. It only ever served calls from Element Classic and other older clients, which cannot call Element X.
- Backups keep cached media files and link-preview images but omit their thumbnails. After a restore, Synapse recreates those thumbnails on request if the images fit the configured size limit.

Updated Synapse to 1.167.0.

- With federation enabled, Element Call and other MatrixRTC clients can join calls hosted by other homeservers.
- Fixes errors when viewing the state or members of a room after rejecting its invite, and stops rooms being forgotten while an invite to them is still pending.
- Fixes disappearing messages stopping for good after a message is removed early by a retention policy.

Full notes: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    es_ES: `**Cree una copia de seguridad nueva después de actualizar.** Esta versión corrige la configuración regional de la base de datos al restaurar. Las copias anteriores conservan su código de restauración original.

Añade llamadas de voz y vídeo para Element X.

- Nuevo: **Llamadas de Element X** en la acción Configuración ejecuta el servidor que Element X necesita para llamadas individuales y en grupo. Queda activado si el ajuste del relé Coturn estaba activado, y desactivado en caso contrario. Para llamar por internet, habilite una dirección IPv4 pública en **Medios de llamada** y redirija el puerto que muestra, TCP y UDP.
- El ajuste del relé Coturn ahora se llama **Relé de llamadas de Element Classic**. Solo ha servido siempre a las llamadas de Element Classic y otros clientes antiguos, que no pueden llamar a Element X.
- Las copias de seguridad conservan los archivos en caché de otros servidores y las imágenes de vista previa de enlaces, pero no sus miniaturas. Tras una restauración, Synapse vuelve a generar las miniaturas cuando se solicitan si las imágenes respetan el límite de tamaño configurado.

Actualiza Synapse a 1.167.0.

- Con la federación activada, Element Call y otros clientes MatrixRTC pueden unirse a llamadas alojadas por otros servidores.
- Corrige errores al ver el estado o los miembros de una sala tras rechazar su invitación, y evita que se olviden salas con una invitación aún pendiente.
- Corrige que los mensajes efímeros dejen de caducar para siempre después de que una política de retención elimine un mensaje antes de tiempo.

Notas completas: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    de_DE: `**Erstellen Sie nach dem Update ein neues Backup.** Diese Version korrigiert die Datenbank-Locale bei der Wiederherstellung. Ältere Backups behalten ihren ursprünglichen Wiederherstellungscode.

Fügt Sprach- und Videoanrufe für Element X hinzu.

- Neu: **Element-X-Anrufe** in der Aktion „Konfiguration“ betreibt den Anrufserver für Einzel- und Gruppenanrufe. Er ist eingeschaltet, wenn die Coturn-Relay-Einstellung eingeschaltet war, sonst aus. Für Internetanrufe aktivieren Sie eine öffentliche IPv4-Adresse unter **Anrufmedien** und leiten den dort angezeigten Port für TCP und UDP weiter.
- Die Coturn-Relay-Einstellung heißt jetzt **Anruf-Relay für Element Classic**. Sie hat immer nur Anrufe aus Element Classic und anderen älteren Clients bedient, die Element X nicht anrufen können.
- Backups enthalten zwischengespeicherte Dateien von anderen Homeservern und Bilder für Linkvorschauen, aber nicht deren Miniaturbilder. Nach der Wiederherstellung erzeugt Synapse die Miniaturbilder bei Bedarf neu, sofern die Bilder die konfigurierte Größenbegrenzung einhalten.

Aktualisiert Synapse auf 1.167.0.

- Bei aktivierter Föderation können Element Call und andere MatrixRTC-Clients Anrufen beitreten, die von anderen Homeservern bereitgestellt werden.
- Behebt Fehler beim Anzeigen des Status oder der Mitglieder eines Raums nach dem Ablehnen seiner Einladung und verhindert, dass Räume mit noch offener Einladung vergessen werden.
- Behebt, dass selbstlöschende Nachrichten dauerhaft nicht mehr ablaufen, nachdem eine Aufbewahrungsrichtlinie eine Nachricht vorzeitig entfernt hat.

Vollständige Hinweise: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    pl_PL: `**Po aktualizacji utwórz nową kopię zapasową.** Ta wersja poprawia ustawienia regionalne bazy danych podczas przywracania. Starsze kopie zachowują pierwotny kod przywracania.

Dodaje połączenia głosowe i wideo dla Element X.

- Nowość: **Połączenia Element X** w akcji Konfiguracja uruchamia serwer rozmów indywidualnych i grupowych. Jest włączony, jeśli ustawienie przekaźnika Coturn było włączone, a w przeciwnym razie wyłączony. Aby dzwonić przez internet, włącz publiczny adres IPv4 w **Mediach połączeń** i przekieruj pokazany tam port, TCP i UDP.
- Ustawienie przekaźnika Coturn nazywa się teraz **Przekaźnik połączeń Element Classic**. Zawsze obsługiwało tylko połączenia z Element Classic i innych starszych klientów, które nie mogą dzwonić do Element X.
- Kopie zapasowe zachowują pliki z pamięci podręcznej innych serwerów i obrazy podglądu linków, ale nie ich miniatury. Po przywróceniu Synapse odtwarza miniatury na żądanie, jeśli obrazy mieszczą się w ustawionym limicie rozmiaru.

Aktualizuje Synapse do 1.167.0.

- Po włączeniu federacji Element Call i inne klienty MatrixRTC mogą dołączać do połączeń hostowanych przez inne serwery.
- Naprawia błędy przy wyświetlaniu stanu lub członków pokoju po odrzuceniu zaproszenia do niego i zapobiega zapominaniu pokoi, do których zaproszenie wciąż oczekuje.
- Naprawia trwałe zatrzymanie wygasania znikających wiadomości po tym, jak polityka przechowywania usunie wiadomość przed czasem.

Pełne informacje: https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
    fr_FR: `**Créez une nouvelle sauvegarde après la mise à jour.** Cette version corrige les paramètres régionaux de la base de données lors de la restauration. Les anciennes sauvegardes conservent leur code de restauration d'origine.

Ajoute les appels vocaux et vidéo pour Element X.

- Nouveau : **Appels Element X** dans l'action Configuration lance le serveur d'appels individuels et de groupe. Il est activé si le réglage du relais Coturn l'était, et désactivé sinon. Pour appeler par internet, activez une adresse IPv4 publique dans **Médias d'appel** et redirigez le port qu'elle indique, en TCP et en UDP.
- Le réglage du relais Coturn s'appelle désormais **Relais d'appels Element Classic**. Il n'a jamais servi qu'aux appels d'Element Classic et d'autres clients plus anciens, qui ne peuvent pas appeler Element X.
- Les sauvegardes conservent les fichiers mis en cache depuis d'autres serveurs et les images d'aperçu de liens, mais pas leurs miniatures. Après une restauration, Synapse recrée ces miniatures à la demande si les images respectent la limite de taille configurée.

Met à jour Synapse vers 1.167.0.

- Avec la fédération activée, Element Call et les autres clients MatrixRTC peuvent rejoindre des appels hébergés par d'autres serveurs.
- Corrige des erreurs lors de l'affichage de l'état ou des membres d'un salon après le refus de son invitation, et empêche d'oublier un salon dont l'invitation est encore en attente.
- Corrige l'arrêt définitif de l'expiration des messages éphémères après qu'une politique de rétention a supprimé un message en avance.

Notes complètes : https://github.com/element-hq/synapse/blob/v1.167.0/CHANGES.md`,
  },
  migrations: {
    up: async ({ effects }) => {
      if (await storeJson.read((s) => s.turn).once()) {
        await storeJson.merge(effects, { calls: true })
      }
      await homeserverYaml.update(effects, (config) => {
        if (!config) return null
        let changed = false
        for (const listener of config.listeners) {
          if (
            listener.resources.some(
              ({ names }) =>
                names.includes('federation') || names.includes('openid'),
            )
          ) {
            continue
          }
          const index = listener.resources.findIndex(({ names }) =>
            names.includes('client'),
          )
          if (index === -1) continue
          listener.resources[index] = {
            ...listener.resources[index],
            names: clientResourceNames(false),
          }
          changed = true
        }
        return changed ? config : null
      })
    },
    down: IMPOSSIBLE,
  },
})
