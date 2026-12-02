import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { ForbiddenError, NotFoundError } from '../errors/AppError.js';
import type { MessageStore, SendMessageInput } from './interfaces.js';
import type { LastSeenRecord, Message } from '../types/chat.js';

export class FirestoreMessageStore implements MessageStore {
  constructor(private readonly db: Firestore) {}

  private messagesCollection(chatId: string) {
    return this.db.collection('chats').doc(chatId).collection('messages');
  }

  private lastSeenCollection(chatId: string) {
    return this.db.collection('chats').doc(chatId).collection('lastSeen');
  }

  async sendMessage(input: SendMessageInput): Promise<Message> {
    const id = randomUUID();
    const now = Date.now();
    const message: Message = {
      id,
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

    await this.messagesCollection(input.chatId).doc(id).set(message);
    return message;
  }

  async getMessages(chatId: string, limit: number): Promise<Message[]> {
    const snapshot = await this.messagesCollection(chatId)
      .orderBy('createdAt', 'asc')
      .limit(limit)
      .get();

    return snapshot.docs.map((doc) => doc.data() as Message);
  }

  async getMessageById(
    chatId: string,
    messageId: string,
  ): Promise<Message | null> {
    const doc = await this.messagesCollection(chatId).doc(messageId).get();
    if (!doc.exists) {
      return null;
    }
    return doc.data() as Message;
  }

  async markMessageRead(
    chatId: string,
    messageId: string,
    userId: string,
  ): Promise<Message> {
    const docRef = this.messagesCollection(chatId).doc(messageId);
    const snap = await docRef.get();
    if (!snap.exists) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }

    const readAt = Date.now();
    await docRef.update({
      [`readBy.${userId}`]: readAt,
    });

    const updated = await docRef.get();
    return updated.data() as Message;
  }

  async updateLastSeen(
    chatId: string,
    userId: string,
    messageId: string,
  ): Promise<LastSeenRecord> {
    const messageSnap = await this.messagesCollection(chatId)
      .doc(messageId)
      .get();
    if (!messageSnap.exists) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }

    const record: LastSeenRecord = {
      userId,
      chatId,
      messageId,
      updatedAt: Date.now(),
    };

    await this.lastSeenCollection(chatId).doc(userId).set(record);
    return record;
  }

  async getLastSeen(
    chatId: string,
    userId: string,
  ): Promise<LastSeenRecord | null> {
    const snap = await this.lastSeenCollection(chatId).doc(userId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as LastSeenRecord;
  }

  async editMessage(
    chatId: string,
    messageId: string,
    senderId: string,
    text: string,
  ): Promise<Message> {
    const docRef = this.messagesCollection(chatId).doc(messageId);
    const snap = await docRef.get();
    if (!snap.exists) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }

    const existing = snap.data() as Message;
    if (existing.senderId !== senderId) {
      throw new ForbiddenError('Only the sender can edit this message');
    }
    if (existing.isDeleted) {
      throw new ForbiddenError('Cannot edit a deleted message');
    }

    const updatedAt = Date.now();
    await docRef.update({
      text,
      updatedAt,
      isEdited: true,
    });

    const updated = await docRef.get();
    return updated.data() as Message;
  }

  async deleteMessage(
    chatId: string,
    messageId: string,
    senderId: string,
  ): Promise<Message> {
    const docRef = this.messagesCollection(chatId).doc(messageId);
    const snap = await docRef.get();
    if (!snap.exists) {
      throw new NotFoundError(`Message ${messageId} not found in chat ${chatId}`);
    }

    const existing = snap.data() as Message;
    if (existing.senderId !== senderId) {
      throw new ForbiddenError('Only the sender can delete this message');
    }

    const updatedAt = Date.now();
    await docRef.update({
      text: '',
      updatedAt,
      isDeleted: true,
    });

    const updated = await docRef.get();
    return updated.data() as Message;
  }
}
