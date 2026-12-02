import express, { type Express } from 'express';
import { errorHandler } from './middleware/errorHandler.js';
import { createChatRouter } from './routes/chatRoutes.js';
import { createUserRouter } from './routes/userRoutes.js';
import type { ChatService } from './services/chatService.js';

export function createApp(chatService: ChatService): Express {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/chat', createChatRouter(chatService));
  app.use('/user', createUserRouter(chatService));

  app.use(errorHandler);
  return app;
}
