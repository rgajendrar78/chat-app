import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { initFirestore } from './db/firebase.js';
import { createPgPool, runSchema } from './db/postgres.js';
import { FirestoreMessageStore } from './repositories/firestoreMessageStore.js';
import {
  InMemoryMessageStore,
  InMemoryRelationalStore,
} from './repositories/inMemoryStores.js';
import type { MessageStore, RelationalStore } from './repositories/interfaces.js';
import { PostgresRelationalStore } from './repositories/postgresStore.js';
import { ChatService } from './services/chatService.js';

async function bootstrap(): Promise<void> {
  const config = loadEnv();

  let relationalStore: RelationalStore;
  let messageStore: MessageStore;

  if (config.useInMemoryStores) {
    relationalStore = new InMemoryRelationalStore();
    messageStore = new InMemoryMessageStore();
    console.log('Using in-memory stores (USE_IN_MEMORY_STORES=true)');
  } else {
    const pool = createPgPool(config.databaseUrl);
    await runSchema(pool);

    const firestore = initFirestore(config);
    relationalStore = new PostgresRelationalStore(pool);
    messageStore = new FirestoreMessageStore(firestore);
  }

  const chatService = new ChatService(relationalStore, messageStore);

  const app = createApp(chatService);
  const server = app.listen(config.port, () => {
    console.log(`Chat backend listening on port ${config.port}`);
  });

  const shutdown = async () => {
    server.close();
    await relationalStore.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err: unknown) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
