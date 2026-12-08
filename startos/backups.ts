import { homeserverYaml } from './fileModels/homeserver.yml'
import { sdk } from './sdk'
import { importSubpath, postgresDb, postgresUser } from './utils'

export const { createBackup, restoreInit } = sdk.setupBackups(async () =>
  sdk.Backups.withPgDump({
    imageId: 'postgres',
    dbVolume: 'db',
    mountpoint: '/var/lib/postgresql',
    pgdataPath: '/data',
    database: postgresDb,
    user: postgresUser,
    // Restore re-runs initdb itself, without the POSTGRES_INITDB_ARGS `main`
    // gives the postgres daemon, so the locale has to be repeated here.
    // Otherwise the cluster takes the image's en_US.utf8 and Synapse refuses
    // to open the restored database ("incorrect collation").
    initdbArgs: ['--encoding=UTF8', '--locale=C'],
    password: async () => {
      const config = await homeserverYaml.read().once()
      if (!config) throw new Error('homeserver.yaml not found')
      return config.database.args.password
    },
  })
    .addVolume('main')
    // A staged migration is input to the import action, not homeserver data,
    // and its pg_dump is the size of the database — leaving it in would grow
    // every backup until the operator clears the directory out.
    .setOptions({ exclude: [`/${importSubpath}`] }),
)
