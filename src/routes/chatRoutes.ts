import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ChatService } from '../services/chatService.js';
import {
  addGroupMemberSchema,
  createDirectChatSchema,
  createGroupChatSchema,
  deleteMessageSchema,
  editMessageSchema,
  getMessagesQuerySchema,
  markReadSchema,
  removeGroupMemberSchema,
  sendMessageSchema,
  updateLastSeenSchema,
} from '../validation/schemas.js';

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

export function createChatRouter(chatService: ChatService): Router {
  const router = Router();

  // 1. Create or Get 1:1 Chat
  router.post(
    '/create',
    asyncHandler(async (req, res) => {
      const body = createDirectChatSchema.parse(req.body);
      const result = await chatService.createOrGetDirectChat(
        body.userAId,
        body.userBId,
      );
      res.status(result.created ? 201 : 200).json(result);
    }),
  );

  // Bonus: Create Group Chat
  router.post(
    '/group',
    asyncHandler(async (req, res) => {
      const body = createGroupChatSchema.parse(req.body);
      const chat = await chatService.createGroupChat(
        body.name,
        body.creatorId,
        body.memberIds,
      );
      res.status(201).json({ chatId: chat.id, chat });
    }),
  );

  // Bonus: Add member to Group Chat
  router.post(
    '/:chatId/members',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const body = addGroupMemberSchema.parse(req.body);
      const chat = await chatService.addGroupMember(
        chatId,
        body.requesterId,
        body.userId,
      );
      res.status(200).json({ chat });
    }),
  );

  // Bonus: Remove member from Group Chat
  router.delete(
    '/:chatId/members/:userId',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const userId = getParam(req, 'userId');
      const body = removeGroupMemberSchema.parse(req.body);
      const chat = await chatService.removeGroupMember(
        chatId,
        body.requesterId,
        userId,
      );
      res.status(200).json({ chat });
    }),
  );

  // 2. Send Message
  router.post(
    '/:chatId/message/send',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const body = sendMessageSchema.parse(req.body);
      const message = await chatService.sendMessage(
        chatId,
        body.senderId,
        body.text,
      );
      res.status(201).json({ message });
    }),
  );

  // 3. Get Messages ordered by timestamp
  router.get(
    '/:chatId/messages',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const query = getMessagesQuerySchema.parse(req.query);
      const messages = await chatService.getMessages(chatId, query.limit);
      res.status(200).json({ messages });
    }),
  );

  // 4. Mark Message Read
  router.post(
    '/:chatId/message/:messageId/read',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const messageId = getParam(req, 'messageId');
      const body = markReadSchema.parse(req.body);
      const message = await chatService.markMessageRead(
        chatId,
        messageId,
        body.userId,
      );
      res.status(200).json({ message });
    }),
  );

  // Bonus: Edit Message
  router.patch(
    '/:chatId/message/:messageId',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const messageId = getParam(req, 'messageId');
      const body = editMessageSchema.parse(req.body);
      const message = await chatService.editMessage(
        chatId,
        messageId,
        body.senderId,
        body.text,
      );
      res.status(200).json({ message });
    }),
  );

  // Bonus: Delete Message
  router.delete(
    '/:chatId/message/:messageId',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const messageId = getParam(req, 'messageId');
      const body = deleteMessageSchema.parse(req.body);
      const message = await chatService.deleteMessage(
        chatId,
        messageId,
        body.senderId,
      );
      res.status(200).json({ message });
    }),
  );

  // 5. Update Last Seen Message
  router.post(
    '/:chatId/lastseen',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const body = updateLastSeenSchema.parse(req.body);
      const lastSeen = await chatService.updateLastSeen(
        chatId,
        body.userId,
        body.messageId,
      );
      res.status(200).json({ lastSeen });
    }),
  );

  // Helper: Get Last Seen Message for a user in a chat
  router.get(
    '/:chatId/lastseen/:userId',
    asyncHandler(async (req, res) => {
      const chatId = getParam(req, 'chatId');
      const userId = getParam(req, 'userId');
      const lastSeen = await chatService.getLastSeen(chatId, userId);
      res.status(200).json({ lastSeen });
    }),
  );

  return router;
}
