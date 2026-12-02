import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError.js';
import type {
  CreateUserInput,
  MessageStore,
  RelationalStore,
} from '../repositories/interfaces.js';
import type {
  ChatWithMembers,
  LastSeenRecord,
  Message,
  User,
} from '../types/chat.js';

export class ChatService {
  constructor(
    private readonly relationalStore: RelationalStore,
    private readonly messageStore: MessageStore,
  ) {}

  async createUser(input: CreateUserInput): Promise<User> {
    return this.relationalStore.createUser(input);
  }

  async getUser(userId: string): Promise<User> {
    const user = await this.relationalStore.getUserById(userId);
    if (!user) {
      throw new NotFoundError(`User ${userId} not found`);
    }
    return user;
  }

  async createOrGetDirectChat(
    userAId: string,
    userBId: string,
  ): Promise<{ chatId: string; chat: ChatWithMembers; created: boolean }> {
    if (userAId === userBId) {
      throw new ValidationError('userAId and userBId must be different users');
    }

    const users = await this.relationalStore.getUsersByIds([userAId, userBId]);
    const foundIds = new Set(users.map((u) => u.id));
    if (!foundIds.has(userAId)) {
      throw new NotFoundError(`User ${userAId} not found`);
    }
    if (!foundIds.has(userBId)) {
      throw new NotFoundError(`User ${userBId} not found`);
    }

    const { chat, created } = await this.relationalStore.createOrGetDirectChat(
      userAId,
      userBId,
    );
    return { chatId: chat.id, chat, created };
  }

  async sendMessage(
    chatId: string,
    senderId: string,
    text: string,
  ): Promise<Message> {
    await this.assertChatMembership(chatId, senderId);
    const message = await this.messageStore.sendMessage({
      chatId,
      senderId,
      text,
    });
    await this.relationalStore.touchChatUpdatedAt(chatId);
    return message;
  }

  async getMessages(chatId: string, limit = 50): Promise<Message[]> {
    const chat = await this.relationalStore.getChatById(chatId);
    if (!chat) {
      throw new NotFoundError(`Chat ${chatId} not found`);
    }
    return this.messageStore.getMessages(chatId, limit);
  }

  async markMessageRead(
    chatId: string,
    messageId: string,
    userId: string,
  ): Promise<Message> {
    await this.assertChatMembership(chatId, userId);
    return this.messageStore.markMessageRead(chatId, messageId, userId);
  }

  async updateLastSeen(
    chatId: string,
    userId: string,
    messageId: string,
  ): Promise<LastSeenRecord> {
    await this.assertChatMembership(chatId, userId);
    return this.messageStore.updateLastSeen(chatId, userId, messageId);
  }

  async getLastSeen(
    chatId: string,
    userId: string,
  ): Promise<LastSeenRecord | null> {
    await this.assertChatMembership(chatId, userId);
    return this.messageStore.getLastSeen(chatId, userId);
  }

  async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const user = await this.relationalStore.getUserById(userId);
    if (!user) {
      throw new NotFoundError(`User ${userId} not found`);
    }
    return this.relationalStore.listUserChats(userId);
  }

  // Bonus: Group chat creation & management
  async createGroupChat(
    name: string,
    creatorId: string,
    memberIds: string[],
  ): Promise<ChatWithMembers> {
    const allIds = Array.from(new Set([creatorId, ...memberIds]));
    const users = await this.relationalStore.getUsersByIds(allIds);
    const foundIds = new Set(users.map((u) => u.id));
    for (const id of allIds) {
      if (!foundIds.has(id)) {
        throw new NotFoundError(`User ${id} not found`);
      }
    }

    return this.relationalStore.createGroupChat({
      name,
      creatorId,
      memberIds: allIds,
    });
  }

  async addGroupMember(
    chatId: string,
    requesterId: string,
    targetUserId: string,
  ): Promise<ChatWithMembers> {
    const chat = await this.relationalStore.getChatById(chatId);
    if (!chat) {
      throw new NotFoundError(`Chat ${chatId} not found`);
    }
    if (chat.type !== 'group') {
      throw new ValidationError('Cannot add members to a direct 1:1 chat');
    }

    const role = await this.relationalStore.getMemberRole(chatId, requesterId);
    if (role !== 'admin') {
      throw new ForbiddenError('Only group admins can add members');
    }

    const targetUser = await this.relationalStore.getUserById(targetUserId);
    if (!targetUser) {
      throw new NotFoundError(`User ${targetUserId} not found`);
    }

    await this.relationalStore.addChatMember(chatId, targetUserId, 'member');
    const updated = await this.relationalStore.getChatById(chatId);
    if (!updated) {
      throw new NotFoundError(`Chat ${chatId} not found`);
    }
    return updated;
  }

  async removeGroupMember(
    chatId: string,
    requesterId: string,
    targetUserId: string,
  ): Promise<ChatWithMembers> {
    const chat = await this.relationalStore.getChatById(chatId);
    if (!chat) {
      throw new NotFoundError(`Chat ${chatId} not found`);
    }
    if (chat.type !== 'group') {
      throw new ValidationError('Cannot remove members from a direct 1:1 chat');
    }

    const requesterRole = await this.relationalStore.getMemberRole(
      chatId,
      requesterId,
    );
    if (!requesterRole) {
      throw new ForbiddenError('Requester is not a member of this group');
    }
    if (requesterId !== targetUserId && requesterRole !== 'admin') {
      throw new ForbiddenError('Only group admins can remove other members');
    }

    await this.relationalStore.removeChatMember(chatId, targetUserId);
    const updated = await this.relationalStore.getChatById(chatId);
    if (!updated) {
      throw new NotFoundError(`Chat ${chatId} not found`);
    }
    return updated;
  }

  // Bonus: Message edit & delete
  async editMessage(
    chatId: string,
    messageId: string,
    senderId: string,
    text: string,
  ): Promise<Message> {
    await this.assertChatMembership(chatId, senderId);
    return this.messageStore.editMessage(chatId, messageId, senderId, text);
  }

  async deleteMessage(
    chatId: string,
    messageId: string,
    senderId: string,
  ): Promise<Message> {
    await this.assertChatMembership(chatId, senderId);
    return this.messageStore.deleteMessage(chatId, messageId, senderId);
  }

  private async assertChatMembership(
    chatId: string,
    userId: string,
  ): Promise<void> {
    const chat = await this.relationalStore.getChatById(chatId);
    if (!chat) {
      throw new NotFoundError(`Chat ${chatId} not found`);
    }
    const isMember = await this.relationalStore.isChatMember(chatId, userId);
    if (!isMember) {
      throw new ForbiddenError(
        `User ${userId} is not a member of chat ${chatId}`,
      );
    }
  }
}
