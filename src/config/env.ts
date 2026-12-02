import dotenv from 'dotenv';

dotenv.config();

export interface EnvConfig {
  port: number;
  nodeEnv: string;
  useInMemoryStores: boolean;
  databaseUrl: string;
  firebaseServiceAccountPath?: string;
  firebaseServiceAccountJson?: string;
  firebaseProjectId?: string;
}

export function loadEnv(): EnvConfig {
  const portRaw = process.env.PORT ?? '3000';
  const port = Number.parseInt(portRaw, 10);
  if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value: ${portRaw}`);
  }

  return {
    port,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    useInMemoryStores: process.env.USE_IN_MEMORY_STORES === 'true',
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgresql://postgres:postgres@localhost:5432/chat_app',
    firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH,
    firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID,
  };
}
