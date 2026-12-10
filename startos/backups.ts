import { homeserverYaml } from './fileModels/homeserver.yml'
import { sdk } from './sdk'
import {
  importSubpath,
  mediaStoreSubpath,
  postgresDb,
  postgresInitdbArgs,
  postgresMountpoint,
  postgresUser,
} from './utils'

export const { createBackup, restoreInit } = sdk.setupBackups(async () =>
  sdk.Backups.withPgDump({
    imageId: 'postgres',
    dbVolume: 'db',
    mountpoint: postgresMountpoint,
    pgdataPath: '/data',
    database: postgresDb,
    user: postgresUser,
    initdbArgs: [...postgresInitdbArgs],
    password: async () => {
      const config = await homeserverYaml.read().once()
      if (!config) throw new Error('homeserver.yaml not found')
      return config.database.args.password
    },
  })
    // A staged migration is input to the import action, not homeserver data,
    // and its pg_dump is the size of the database — leaving it in would grow
    // every backup until the operator clears the directory out.
    .addVolume('main', {
      backupOptions: {
        delete: true,
        exclude: [
          `/${importSubpath}`,
          // Restored remote media and preview rows require their original files.
          `/${mediaStoreSubpath}/remote_thumbnail/`,
          `/${mediaStoreSubpath}/url_cache_thumbnails/`,
        ],
      },
    }),
)
