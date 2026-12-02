import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ConflictError, NotFoundError } from '../errors/AppError.js';
import type {
  CreateGroupChatInput,
  CreateUserInput,
  RelationalStore,
} from './interfaces.js';
import type {
  ChatType,
  ChatWithMembers,
  MemberRole,
  User,
} from '../types/chat.js';

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  created_at: Date;
}

interface ChatRow {
  id: string;
  type: ChatType;
  name: string | null;
  direct_key: string | null;
  created_at: Date;
  updated_at: Date;
}

interface ChatWithMembersRow extends ChatRow {
  member_ids: string[];
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    createdAt: row.created_at,
  };
}

function mapChatWithMembersRow(row: ChatWithMembersRow): ChatWithMembers {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    directKey: row.direct_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    memberIds: row.member_ids ?? [],
  };
}

export function buildDirectKey(userAId: string, userBId: string): string {
  return userAId < userBId ? `${userAId}:${userBId}` : `${userBId}:${userAId}`;
}

export class PostgresRelationalStore implements RelationalStore {
  constructor(private readonly pool: Pool) {}

  async createUser(input: CreateUserInput): Promise<User> {
    const id = input.id ?? randomUUID();
    try {
      const result = await this.pool.query<UserRow>(
        `INSERT INTO users (id, username, display_name)
         VALUES ($1, $2, $3)
         RETURNING id, username, display_name, created_at`,
        [id, input.username, input.displayName],
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to create user');
      }
      return mapUserRow(row);
    } catch (err: unknown) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        err.code === '23505'
      ) {
        throw new ConflictError('User with this ID or username already exists');
      }
      throw err;
    }
  }

  async getUserById(userId: string): Promise<User | null> {
    const result = await this.pool.query<UserRow>(
      `SELECT id, username, display_name, created_at
       FROM users
       WHERE id = $1`,
      [userId],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async getUsersByIds(userIds: string[]): Promise<User[]> {
    if (userIds.length === 0) return [];
    const result = await this.pool.query<UserRow>(
      `SELECT id, username, display_name, created_at
       FROM users
       WHERE id = ANY($1::text[])`,
      [userIds],
    );
    return result.rows.map(mapUserRow);
  }

  async createOrGetDirectChat(
    userAId: string,
    userBId: string,
  ): Promise<{ chat: ChatWithMembers; created: boolean }> {
    const directKey = buildDirectKey(userAId, userBId);
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      const existing = await this.findChatByDirectKey(client, directKey);
      if (existing) {
        await client.query('COMMIT');
        return { chat: existing, created: false };
      }

      const chatId = randomUUID();
      const inserted = await client.query<ChatRow>(
        `INSERT INTO chats (id, type, name, direct_key)
         VALUES ($1, 'direct', NULL, $2)
         ON CONFLICT (direct_key) DO NOTHING
         RETURNING id, type, name, direct_key, created_at, updated_at`,
        [chatId, directKey],
      );

      if (inserted.rows.length === 0) {
        const concurrent = await this.findChatByDirectKey(client, directKey);
        if (!concurrent) {
          throw new Error('Failed to resolve concurrent direct chat creation');
        }
        await client.query('COMMIT');
        return { chat: concurrent, created: false };
      }

      await client.query(
        `INSERT INTO chat_members (chat_id, user_id, role)
         VALUES ($1, $2, 'member'), ($1, $3, 'member')`,
        [chatId, userAId, userBId],
      );

      const chat = await this.findChatByIdWithClient(client, chatId);
      if (!chat) {
        throw new Error('Created chat not found');
      }
      await client.query('COMMIT');
      return { chat, created: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createGroupChat(input: CreateGroupChatInput): Promise<ChatWithMembers> {
    const uniqueMembers = Array.from(
      new Set([input.creatorId, ...input.memberIds]),
    );
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      const chatId = randomUUID();

      await client.query(
        `INSERT INTO chats (id, type, name, direct_key)
         VALUES ($1, 'group', $2, NULL)`,
        [chatId, input.name],
      );

      for (const memberId of uniqueMembers) {
        const role: MemberRole =
          memberId === input.creatorId ? 'admin' : 'member';
        await client.query(
          `INSERT INTO chat_members (chat_id, user_id, role)
           VALUES ($1, $2, $3)`,
          [chatId, memberId, role],
        );
      }

      const chat = await this.findChatByIdWithClient(client, chatId);
      if (!chat) {
        throw new Error('Created group chat not found');
      }
      await client.query('COMMIT');
      return chat;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getChatById(chatId: string): Promise<ChatWithMembers | null> {
    return this.findChatByIdWithClient(this.pool, chatId);
  }

  async isChatMember(chatId: string, userId: string): Promise<boolean> {
    const result = await this.pool.query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2
       ) AS exists`,
      [chatId, userId],
    );
    return Boolean(result.rows[0]?.exists);
  }

  async getMemberRole(
    chatId: string,
    userId: string,
  ): Promise<MemberRole | null> {
    const result = await this.pool.query<{ role: MemberRole }>(
      `SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2`,
      [chatId, userId],
    );
    return result.rows[0]?.role ?? null;
  }

  async addChatMember(
    chatId: string,
    userId: string,
    role: MemberRole = 'member',
  ): Promise<void> {
    const result = await this.pool.query(
      `INSERT INTO chat_members (chat_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (chat_id, user_id) DO NOTHING`,
      [chatId, userId, role],
    );
    if (result.rowCount === 0) {
      throw new ConflictError(`User ${userId} is already a member of chat ${chatId}`);
    }
  }

  async removeChatMember(chatId: string, userId: string): Promise<void> {
    const result = await this.pool.query(
      `DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2`,
      [chatId, userId],
    );
    if (result.rowCount === 0) {
      throw new NotFoundError(`User ${userId} is not a member of chat ${chatId}`);
    }
  }

  async touchChatUpdatedAt(chatId: string): Promise<void> {
    await this.pool.query(
      `UPDATE chats SET updated_at = NOW() WHERE id = $1`,
      [chatId],
    );
  }

  async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const result = await this.pool.query<ChatWithMembersRow>(
      `SELECT
         c.id,
         c.type,
         c.name,
         c.direct_key,
         c.created_at,
         c.updated_at,
         ARRAY_AGG(cm_all.user_id ORDER BY cm_all.joined_at ASC) AS member_ids
       FROM chats c
       INNER JOIN chat_members cm_self
         ON cm_self.chat_id = c.id AND cm_self.user_id = $1
       INNER JOIN chat_members cm_all
         ON cm_all.chat_id = c.id
       GROUP BY c.id
       ORDER BY c.updated_at DESC`,
      [userId],
    );
    return result.rows.map(mapChatWithMembersRow);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async findChatByDirectKey(
    client: PoolClient,
    directKey: string,
  ): Promise<ChatWithMembers | null> {
    const result = await client.query<ChatWithMembersRow>(
      `SELECT
         c.id,
         c.type,
         c.name,
         c.direct_key,
         c.created_at,
         c.updated_at,
         ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC) AS member_ids
       FROM chats c
       LEFT JOIN chat_members cm ON cm.chat_id = c.id
       WHERE c.direct_key = $1
       GROUP BY c.id`,
      [directKey],
    );
    return result.rows[0] ? mapChatWithMembersRow(result.rows[0]) : null;
  }

  private async findChatByIdWithClient(
    client: Pool | PoolClient,
    chatId: string,
  ): Promise<ChatWithMembers | null> {
    const result = await client.query<ChatWithMembersRow>(
      `SELECT
         c.id,
         c.type,
         c.name,
         c.direct_key,
         c.created_at,
         c.updated_at,
         ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC) AS member_ids
       FROM chats c
       LEFT JOIN chat_members cm ON cm.chat_id = c.id
       WHERE c.id = $1
       GROUP BY c.id`,
      [chatId],
    );
    return result.rows[0] ? mapChatWithMembersRow(result.rows[0]) : null;
  }
}
