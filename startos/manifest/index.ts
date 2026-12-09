import { setupManifest } from '@start9labs/start-sdk'
import { long, short } from './i18n'

export const manifest = setupManifest({
  id: 'synapse',
  title: 'Synapse',
  license: 'AGPL-3.0',
  packageRepo: 'https://github.com/Start9Labs/synapse-startos',
  upstreamRepo: 'https://github.com/element-hq/synapse',
  marketingUrl: 'https://matrix.org/',
  donationUrl: null,
  description: { short, long },
  volumes: ['main', 'db'],
  images: {
    synapse: {
      source: {
        dockerTag: 'ghcr.io/element-hq/synapse:v1.167.0',
      },
      arch: ['x86_64', 'aarch64'],
    },
    nginx: {
      source: {
        dockerTag: 'nginx:stable-alpine',
      },
      arch: ['x86_64', 'aarch64'],
    },
    postgres: {
      source: {
        dockerTag: 'postgres:16-alpine',
      },
      arch: ['x86_64', 'aarch64'],
    },
    livekit: {
      source: {
        dockerTag: 'livekit/livekit-server:v1.13.11',
      },
      arch: ['x86_64', 'aarch64'],
    },
    'lk-jwt-service': {
      source: {
        dockerTag: 'ghcr.io/element-hq/lk-jwt-service:0.10.0',
      },
      arch: ['x86_64', 'aarch64'],
    },
  },
})
