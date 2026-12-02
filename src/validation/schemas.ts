import { z } from 'zod';

export const createUserSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  username: z.string().trim().min(1).max(100),
  displayName: z.string().trim().min(1).max(150),
});

export const createDirectChatSchema = z.object({
  userAId: z.string().trim().min(1),
  userBId: z.string().trim().min(1),
});

export const sendMessageSchema = z.object({
  senderId: z.string().trim().min(1),
  text: z.string().trim().min(1).max(5000),
});

export const getMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const markReadSchema = z.object({
  userId: z.string().trim().min(1),
});

export const updateLastSeenSchema = z.object({
  userId: z.string().trim().min(1),
  messageId: z.string().trim().min(1),
});

export const createGroupChatSchema = z.object({
  name: z.string().trim().min(1).max(150),
  creatorId: z.string().trim().min(1),
  memberIds: z.array(z.string().trim().min(1)).default([]),
});

export const addGroupMemberSchema = z.object({
  requesterId: z.string().trim().min(1),
  userId: z.string().trim().min(1),
});

export const removeGroupMemberSchema = z.object({
  requesterId: z.string().trim().min(1),
});

export const editMessageSchema = z.object({
  senderId: z.string().trim().min(1),
  text: z.string().trim().min(1).max(5000),
});

export const deleteMessageSchema = z.object({
  senderId: z.string().trim().min(1),
});
