import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'
import {
  clientResourceNames,
  homeserverYaml,
} from '../fileModels/homeserver.yml'
import { rtcMediaPort } from '../utils'

export const current = VersionInfo.of({
  version: '1.166.0:1',
  releaseNotes: {
    en_US: `**Create a new backup after updating.** This version fixes the database locale on restore. Older backups keep their original restore code.

Adds voice and video calls for Element X.

- New: **Element X Calls** in the Config action runs the call server Element X needs for one-to-one and group calls. It is off by default and needs port ${rtcMediaPort} on StartOS. For calls over the internet, enable a public IPv4 address on **Call Media** and forward port ${rtcMediaPort}, TCP and UDP.
- The Coturn relay setting is now called **Element Classic Call Relay**. It only ever served calls from Element Classic and other older clients, which cannot call Element X.`,
    es_ES: `**Cree una copia de seguridad nueva después de actualizar.** Esta versión corrige la configuración regional de la base de datos al restaurar. Las copias anteriores conservan su código de restauración original.

Añade llamadas de voz y vídeo para Element X.

- Nuevo: **Llamadas de Element X** en la acción Configuración ejecuta el servidor que Element X necesita para llamadas individuales y en grupo. Está desactivado de forma predeterminada y necesita el puerto ${rtcMediaPort} en StartOS. Para llamar por internet, habilite una dirección IPv4 pública en **Medios de llamada** y redirija el puerto ${rtcMediaPort}, TCP y UDP.
- El ajuste del relé Coturn ahora se llama **Relé de llamadas de Element Classic**. Solo ha servido siempre a las llamadas de Element Classic y otros clientes antiguos, que no pueden llamar a Element X.`,
    de_DE: `**Erstellen Sie nach dem Update ein neues Backup.** Diese Version korrigiert die Datenbank-Locale bei der Wiederherstellung. Ältere Backups behalten ihren ursprünglichen Wiederherstellungscode.

Fügt Sprach- und Videoanrufe für Element X hinzu.

- Neu: **Element-X-Anrufe** in der Aktion „Konfiguration“ betreibt den Anrufserver für Einzel- und Gruppenanrufe. Er ist standardmäßig aus und benötigt Port ${rtcMediaPort} auf StartOS. Für Internetanrufe aktivieren Sie eine öffentliche IPv4-Adresse unter **Anrufmedien** und leiten Port ${rtcMediaPort} für TCP und UDP weiter.
- Die Coturn-Relay-Einstellung heißt jetzt **Anruf-Relay für Element Classic**. Sie hat immer nur Anrufe aus Element Classic und anderen älteren Clients bedient, die Element X nicht anrufen können.`,
    pl_PL: `**Po aktualizacji utwórz nową kopię zapasową.** Ta wersja poprawia ustawienia regionalne bazy danych podczas przywracania. Starsze kopie zachowują pierwotny kod przywracania.

Dodaje połączenia głosowe i wideo dla Element X.

- Nowość: **Połączenia Element X** w akcji Konfiguracja uruchamia serwer rozmów indywidualnych i grupowych. Jest domyślnie wyłączony i wymaga portu ${rtcMediaPort} w StartOS. Aby dzwonić przez internet, włącz publiczny adres IPv4 w **Mediach połączeń** i przekieruj port ${rtcMediaPort}, TCP i UDP.
- Ustawienie przekaźnika Coturn nazywa się teraz **Przekaźnik połączeń Element Classic**. Zawsze obsługiwało tylko połączenia z Element Classic i innych starszych klientów, które nie mogą dzwonić do Element X.`,
    fr_FR: `**Créez une nouvelle sauvegarde après la mise à jour.** Cette version corrige les paramètres régionaux de la base de données lors de la restauration. Les anciennes sauvegardes conservent leur code de restauration d'origine.

Ajoute les appels vocaux et vidéo pour Element X.

- Nouveau : **Appels Element X** dans l'action Configuration lance le serveur d'appels individuels et de groupe. Il est désactivé par défaut et nécessite le port ${rtcMediaPort} sur StartOS. Pour appeler par internet, activez une adresse IPv4 publique dans **Médias d'appel** et redirigez le port ${rtcMediaPort}, en TCP et en UDP.
- Le réglage du relais Coturn s'appelle désormais **Relais d'appels Element Classic**. Il n'a jamais servi qu'aux appels d'Element Classic et d'autres clients plus anciens, qui ne peuvent pas appeler Element X.`,
  },
  migrations: {
    up: async ({ effects }) => {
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
