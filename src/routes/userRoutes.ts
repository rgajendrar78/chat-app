import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ChatService } from '../services/chatService.js';
import { createUserSchema } from '../validation/schemas.js';

type AsyncHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void>;

function asyncHandler(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void fn(req, res, next).catch(next);
  };
}

function getParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing route parameter: ${name}`);
  }
  return value;
}

export function createUserRouter(chatService: ChatService): Router {
  const router = Router();

  // Create User (for relational DB setup)
  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const body = createUserSchema.parse(req.body);
      const user = await chatService.createUser(body);
      res.status(201).json({ user });
    }),
  );

  // Get User by ID
  router.get(
    '/:userId',
    asyncHandler(async (req, res) => {
      const userId = getParam(req, 'userId');
      const user = await chatService.getUser(userId);
      res.status(200).json({ user });
    }),
  );

  // 6. List User Chats with member IDs from relational DB
  router.get(
    '/:userId/chats',
    asyncHandler(async (req, res) => {
      const userId = getParam(req, 'userId');
      const chats = await chatService.listUserChats(userId);
      res.status(200).json({ chats });
    }),
  );

  return router;
}
