export const LEGACY_SCHEMA_MESSAGE =
  "O banco em {dir} usa o esquema antigo, sem organizações. Apague essa pasta e rode `bun run seed` para recriar os dados de exemplo.";

export const DATABASE_FILE = "runelay.db";

export const LEGACY_DATABASE_FILE = "runeley.db";

export const DATABASE_SIDECARS = ["", "-wal", "-shm"] as const;

export const DATABASE_FILE_MODE = 0o600;

export const DATA_DIR_MODE = 0o700;
export const BUSY_TIMEOUT_MS = 100;
