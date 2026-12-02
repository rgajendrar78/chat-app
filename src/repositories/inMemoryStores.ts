import { randomUUID } from 'node:crypto';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../errors/AppError.js';
import type {
  CreateGroupChatInput,
  CreateUserInput,
  MessageStore,
  RelationalStore,
  SendMessageInput,
} from './interfaces.js';
import { buildDirectKey } from './postgresStore.js';
import type {
  Chat,
  ChatMember,
  ChatWithMembers,
  LastSeenRecord,
  MemberRole,
  Message,
  User,
} from '../types/chat.js';

export class InMemoryRelationalStore implements RelationalStore {
  private readonly users = new Map<string, User>();
  private readonly chats = new Map<string, Chat>();
  private readonly members = new Map<string, ChatMember[]>();

  async createUser(input: CreateUserInput): Promise<User> {
    const id = input.id ?? randomUUID();
    if (this.users.has(id)) {
      throw new ConflictError('User with this ID already exists');
    }
    for (const existing of this.users.values()) {
      if (existing.username === input.username) {
        throw new ConflictError('User with this username already exists');
      }
    }
    const user: User = {
      id,
      username: input.username,
      displayName: input.displayName,
      createdAt: new Date(),
    };
    this.users.set(id, user);
    return user;
  }

  async getUserById(userId: string): Promise<User | null> {
    return this.users.get(userId) ?? null;
  }

  async getUsersByIds(userIds: string[]): Promise<User[]> {
    const result: User[] = [];
    for (const id of userIds) {
      const user = this.users.get(id);
      if (user) result.push(user);
    }
    return result;
  }

  async createOrGetDirectChat(
    userAId: string,
    userBId: string,
  ): Promise<{ chat: ChatWithMembers; created: boolean }> {
    const directKey = buildDirectKey(userAId, userBId);
    for (const chat of this.chats.values()) {
      if (chat.directKey === directKey) {
        return {
          chat: this.attachMembers(chat),
          created: false,
        };
      }
    }

    const now = new Date();
    const chat: Chat = {
      id: randomUUID(),
      type: 'direct',
      name: null,
      directKey,
      createdAt: now,
      updatedAt: now,
    };
    this.chats.set(chat.id, chat);
    this.members.set(chat.id, [
      { chatId: chat.id, userId: userAId, role: 'member', joinedAt: now },
      { chatId: chat.id, userId: userBId, role: 'member', joinedAt: now },
    ]);

    return { chat: this.attachMembers(chat), created: true };
  }

  async createGroupChat(input: CreateGroupChatInput): Promise<ChatWithMembers> {
    const now = new Date();
    const chat: Chat = {
      id: randomUUID(),
      type: 'group',
      name: input.name,
      directKey: null,
      createdAt: now,
      updatedAt: now,
    };
    this.chats.set(chat.id, chat);

    const uniqueMembers = Array.from(
      new Set([input.creatorId, ...input.memberIds]),
    );
    this.members.set(
      chat.id,
      uniqueMembers.map((userId) => ({
        chatId: chat.id,
        userId,
        role: userId === input.creatorId ? 'admin' : 'member',
        joinedAt: now,
      })),
    );

    return this.attachMembers(chat);
  }

  async getChatById(chatId: string): Promise<ChatWithMembers | null> {
    const chat = this.chats.get(chatId);
    return chat ? this.attachMembers(chat) : null;
  }

  async isChatMember(chatId: string, userId: string): Promise<boolean> {
    const list = this.members.get(chatId) ?? [];
    return list.some((m) => m.userId === userId);
  }

  async getMemberRole(
    chatId: string,
    userId: string,
  ): Promise<MemberRole | null> {
    const list = this.members.get(chatId) ?? [];
    return list.find((m) => m.userId === userId)?.role ?? null;
  }

  async addChatMember(
    chatId: string,
    userId: string,
    role: MemberRole = 'member',
  ): Promise<void> {
    const list = this.members.get(chatId) ?? [];
    if (list.some((m) => m.userId === userId)) {
      throw new ConflictError(`User ${userId} is already a member of chat ${chatId}`);
    }
    list.push({ chatId, userId, role, joinedAt: new Date() });
    this.members.set(chatId, list);
  }

  async removeChatMember(chatId: string, userId: string): Promise<void> {
    const list = this.members.get(chatId) ?? [];
    const next = list.filter((m) => m.userId !== userId);
    if (next.length === list.length) {
      throw new NotFoundError(`User ${userId} is not a member of chat ${chatId}`);
    }
    this.members.set(chatId, next);
  }

  async touchChatUpdatedAt(chatId: string): Promise<void> {
    const chat = this.chats.get(chatId);
    if (chat) {
      chat.updatedAt = new Date();
    }
  }

  async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const result: ChatWithMembers[] = [];
    for (const chat of this.chats.values()) {
      const list = this.members.get(chat.id) ?? [];
      if (list.some((m) => m.userId === userId)) {
        result.push(this.attachMembers(chat));
      }
    }
    return result.sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  }

  async close(): Promise<void> {
    // No-op for in-memory store
  }

  private attachMembers(chat: Chat): ChatWithMembers {
    const list = this.members.get(chat.id) ?? [];
    return {
      ...chat,
      memberIds: list.map((m) => m.userId),
    };
  }
}

export class InMemoryMessageStore implements MessageStore {
  private readonly messages = new Map<string, Message[]>();
  private readonly lastSeen = new Map<string, LastSeenRecord>();
  private clock = 1000;

  private nextTimestamp(): number {
    this.clock += 1;
    return this.clock;
  }

  async sendMessage(input: SendMessageInput): Promise<Message> {
    const now = this.nextTimestamp();
    const message: Message = {
      id: randomUUID(),
      chatId: input.chatId,
      senderId: input.senderId,
      text: input.text,
      createdAt: now,
      updatedAt: null,
      isEdited: false,
      isDeleted: false,
      readBy: {
        [input.senderId]: now,
      },
    };
    const list = this.messages.get(input.chatId) ?? [];
    list.push(message);
    this.messages.set(input.chatId, list);
    return { ...message, readBy: { ...message.readBy } };
  }

  async getMessages(chatId: string, limit: number): Promise<Message[]> {
    const list = this.messages.get(chatId) ?? [];
    return [...list]
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, limit)
      .map((m) => ({ ...m, readBy: { ...m.readBy } }));
  }

  async getMessageById(
    chatId: string,
    messageId: string,
  ): Promise<Message | null> {
    const list = this.messages.get(chatId) ?? [];
    const found = list.find((m) => m.id === messageId);
    return found ? { ...found, readBy: { ...found.readBy } } : null;
  }

  async markMessageRead(
    chatId: string,
    messageId: string,
    userId: string,
  ): Promise<Message> {
    const list = this.messages.get(chatId) ?? [];
    const found = list.find((m) => m.id === messageId);
    if (!found) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }
    found.readBy[userId] = this.nextTimestamp();
    return { ...found, readBy: { ...found.readBy } };
  }

  async updateLastSeen(
    chatId: string,
    userId: string,
    messageId: string,
  ): Promise<LastSeenRecord> {
    const list = this.messages.get(chatId) ?? [];
    const found = list.find((m) => m.id === messageId);
    if (!found) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }
    const record: LastSeenRecord = {
      userId,
      chatId,
      messageId,
      updatedAt: this.nextTimestamp(),
    };
    this.lastSeen.set(`${chatId}:${userId}`, record);
    return { ...record };
  }

  async getLastSeen(
    chatId: string,
    userId: string,
  ): Promise<LastSeenRecord | null> {
    const record = this.lastSeen.get(`${chatId}:${userId}`);
    return record ? { ...record } : null;
  }

  async editMessage(
    chatId: string,
    messageId: string,
    senderId: string,
    text: string,
  ): Promise<Message> {
    const list = this.messages.get(chatId) ?? [];
    const found = list.find((m) => m.id === messageId);
    if (!found) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }
    if (found.senderId !== senderId) {
      throw new ForbiddenError('Only the sender can edit this message');
    }
    if (found.isDeleted) {
      throw new ForbiddenError('Cannot edit a deleted message');
    }
    found.text = text;
    found.updatedAt = this.nextTimestamp();
    found.isEdited = true;
    return { ...found, readBy: { ...found.readBy } };
  }

  async deleteMessage(
    chatId: string,
    messageId: string,
    senderId: string,
  ): Promise<Message> {
    const list = this.messages.get(chatId) ?? [];
    const found = list.find((m) => m.id === messageId);
    if (!found) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }
    if (found.senderId !== senderId) {
      throw new ForbiddenError('Only the sender can delete this message');
    }
    found.text = '';
    found.updatedAt = this.nextTimestamp();
    found.isDeleted = true;
    return { ...found, readBy: { ...found.readBy } };
  }
}
