import type {
  ChatWithMembers,
  LastSeenRecord,
  MemberRole,
  Message,
  User,
} from '../types/chat.js';

export interface CreateUserInput {
  id?: string;
  username: string;
  displayName: string;
}

export interface CreateGroupChatInput {
  name: string;
  creatorId: string;
  memberIds: string[];
}

export interface RelationalStore {
  createUser(input: CreateUserInput): Promise<User>;
  getUserById(userId: string): Promise<User | null>;
  getUsersByIds(userIds: string[]): Promise<User[]>;

  createOrGetDirectChat(
    userAId: string,
    userBId: string,
  ): Promise<{ chat: ChatWithMembers; created: boolean }>;

  createGroupChat(input: CreateGroupChatInput): Promise<ChatWithMembers>;
  getChatById(chatId: string): Promise<ChatWithMembers | null>;
  isChatMember(chatId: string, userId: string): Promise<boolean>;
  getMemberRole(chatId: string, userId: string): Promise<MemberRole | null>;
  addChatMember(chatId: string, userId: string, role?: MemberRole): Promise<void>;
  removeChatMember(chatId: string, userId: string): Promise<void>;
  touchChatUpdatedAt(chatId: string): Promise<void>;
  listUserChats(userId: string): Promise<ChatWithMembers[]>;
  close(): Promise<void>;
}

export interface SendMessageInput {
  chatId: string;
  senderId: string;
  text: string;
}

export interface MessageStore {
  sendMessage(input: SendMessageInput): Promise<Message>;
  getMessages(chatId: string, limit: number): Promise<Message[]>;
  getMessageById(chatId: string, messageId: string): Promise<Message | null>;
  markMessageRead(
    chatId: string,
    messageId: string,
    userId: string,
  ): Promise<Message>;
  updateLastSeen(
    chatId: string,
    userId: string,
    messageId: string,
  ): Promise<LastSeenRecord>;
  getLastSeen(chatId: string, userId: string): Promise<LastSeenRecord | null>;
  editMessage(
    chatId: string,
    messageId: string,
    senderId: string,
    text: string,
  ): Promise<Message>;
  deleteMessage(
    chatId: string,
    messageId: string,
    senderId: string,
  ): Promise<Message>;
}
