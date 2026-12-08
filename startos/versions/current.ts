import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'
import {
  clientResourceNames,
  homeserverYaml,
} from '../fileModels/homeserver.yml'

export const current = VersionInfo.of({
  version: '1.166.0:1',
  releaseNotes: {
    en_US: `Adds voice and video calls for Element X.

- New: **Element X Calls** in the Config action runs the call server Element X needs for one-to-one and group calls. It is off until you turn it on. Calls work on your local network straight away; for calls over the internet, enable the public IPv4 address on the new **Call Media** interface and forward its port, TCP and UDP.
- The Coturn relay setting is now called **Element Classic Call Relay**. It only ever served calls from Element Classic and other older clients, which cannot call Element X.`,
    es_ES: `Añade llamadas de voz y vídeo para Element X.

- Nuevo: **Llamadas de Element X** en la acción Configuración ejecuta el servidor de llamadas que Element X necesita para llamadas individuales y en grupo. Está desactivado hasta que lo active. Las llamadas funcionan en su red local de inmediato; para llamadas por internet, habilite la dirección IPv4 pública en la nueva interfaz **Medios de llamada** y redirija su puerto, TCP y UDP.
- El ajuste del relé Coturn ahora se llama **Relé de llamadas de Element Classic**. Solo ha servido siempre a las llamadas de Element Classic y otros clientes antiguos, que no pueden llamar a Element X.`,
    de_DE: `Fügt Sprach- und Videoanrufe für Element X hinzu.

- Neu: **Element-X-Anrufe** in der Aktion „Konfiguration“ betreibt den Anrufserver, den Element X für Einzel- und Gruppenanrufe braucht. Er ist aus, bis Sie ihn einschalten. Anrufe funktionieren in Ihrem lokalen Netzwerk sofort; für Anrufe über das Internet aktivieren Sie die öffentliche IPv4-Adresse der neuen Schnittstelle **Anrufmedien** und leiten deren Port weiter, TCP und UDP.
- Die Coturn-Relay-Einstellung heißt jetzt **Anruf-Relay für Element Classic**. Sie hat immer nur Anrufe aus Element Classic und anderen älteren Clients bedient, die Element X nicht anrufen können.`,
    pl_PL: `Dodaje połączenia głosowe i wideo dla Element X.

- Nowość: **Połączenia Element X** w akcji Konfiguracja uruchamia serwer połączeń, którego Element X potrzebuje do rozmów indywidualnych i grupowych. Jest wyłączony, dopóki go nie włączysz. Połączenia działają w sieci lokalnej od razu; aby dzwonić przez internet, włącz publiczny adres IPv4 w nowym interfejsie **Media połączeń** i przekieruj jego port, TCP i UDP.
- Ustawienie przekaźnika Coturn nazywa się teraz **Przekaźnik połączeń Element Classic**. Zawsze obsługiwało tylko połączenia z Element Classic i innych starszych klientów, które nie mogą dzwonić do Element X.`,
    fr_FR: `Ajoute les appels vocaux et vidéo pour Element X.

- Nouveau : **Appels Element X** dans l'action Configuration exécute le serveur d'appels dont Element X a besoin pour les appels individuels et de groupe. Il reste désactivé jusqu'à ce que vous l'activiez. Les appels fonctionnent tout de suite sur votre réseau local ; pour appeler par internet, activez l'adresse IPv4 publique de la nouvelle interface **Médias d'appel** et redirigez son port, en TCP et en UDP.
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
