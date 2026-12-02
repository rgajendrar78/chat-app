export type ChatType = 'direct' | 'group';
export type MemberRole = 'admin' | 'member';

export interface User {
  id: string;
  username: string;
  displayName: string;
  createdAt: Date;
}

export interface Chat {
  id: string;
  type: ChatType;
  name: string | null;
  directKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatMember {
  chatId: string;
  userId: string;
  role: MemberRole;
  joinedAt: Date;
}

export interface ChatWithMembers extends Chat {
  memberIds: string[];
}

export interface Message {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  createdAt: number; // Epoch milliseconds for deterministic ordering
  updatedAt: number | null;
  isEdited: boolean;
  isDeleted: boolean;
  readBy: Record<string, number>; // userId -> readAt epoch ms
}

export interface LastSeenRecord {
  userId: string;
  chatId: string;
  messageId: string;
  updatedAt: number;
}
