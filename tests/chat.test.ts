import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ChatService } from '../src/services/chatService.js';
import {
  InMemoryMessageStore,
  InMemoryRelationalStore,
} from '../src/repositories/inMemoryStores.js';

describe('Chat Backend API', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    const relationalStore = new InMemoryRelationalStore();
    const messageStore = new InMemoryMessageStore();
    const chatService = new ChatService(relationalStore, messageStore);
    app = createApp(chatService);

    await request(app)
      .post('/user')
      .send({ id: 'alice', username: 'alice', displayName: 'Alice' })
      .expect(201);

    await request(app)
      .post('/user')
      .send({ id: 'bob', username: 'bob', displayName: 'Bob' })
      .expect(201);

    await request(app)
      .post('/user')
      .send({ id: 'carol', username: 'carol', displayName: 'Carol' })
      .expect(201);
  });

  it('creates or gets a 1:1 chat idempotently regardless of user order', async () => {
    const first = await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'bob' })
      .expect(201);

    expect(first.body.created).toBe(true);
    expect(first.body.chatId).toBeTypeOf('string');
    expect(first.body.chat.memberIds).toEqual(['alice', 'bob']);

    const second = await request(app)
      .post('/chat/create')
      .send({ userAId: 'bob', userBId: 'alice' })
      .expect(200);

    expect(second.body.created).toBe(false);
    expect(second.body.chatId).toBe(first.body.chatId);
  });

  it('rejects creating a 1:1 chat with the same user or missing users', async () => {
    await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'alice' })
      .expect(400);

    await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'unknown' })
      .expect(404);
  });

  it('sends messages, orders them by timestamp, and enforces membership', async () => {
    const chatRes = await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'bob' })
      .expect(201);
    const chatId = chatRes.body.chatId as string;

    const msg1 = await request(app)
      .post(`/chat/${chatId}/message/send`)
      .send({ senderId: 'alice', text: 'Hello Bob!' })
      .expect(201);

    const msg2 = await request(app)
      .post(`/chat/${chatId}/message/send`)
      .send({ senderId: 'bob', text: 'Hi Alice!' })
      .expect(201);

    // Non-member cannot send message
    await request(app)
      .post(`/chat/${chatId}/message/send`)
      .send({ senderId: 'carol', text: 'Intruder!' })
      .expect(403);

    const listRes = await request(app)
      .get(`/chat/${chatId}/messages?limit=50`)
      .expect(200);

    expect(listRes.body.messages).toHaveLength(2);
    expect(listRes.body.messages[0].id).toBe(msg1.body.message.id);
    expect(listRes.body.messages[1].id).toBe(msg2.body.message.id);
    expect(listRes.body.messages[0].createdAt).toBeLessThan(
      listRes.body.messages[1].createdAt,
    );
  });

  it('marks messages as read and tracks last seen per user', async () => {
    const chatRes = await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'bob' })
      .expect(201);
    const chatId = chatRes.body.chatId as string;

    const msgRes = await request(app)
      .post(`/chat/${chatId}/message/send`)
      .send({ senderId: 'alice', text: 'Did you see this?' })
      .expect(201);
    const messageId = msgRes.body.message.id as string;

    const readRes = await request(app)
      .post(`/chat/${chatId}/message/${messageId}/read`)
      .send({ userId: 'bob' })
      .expect(200);

    expect(readRes.body.message.readBy.alice).toBeTypeOf('number');
    expect(readRes.body.message.readBy.bob).toBeTypeOf('number');

    const lastSeenRes = await request(app)
      .post(`/chat/${chatId}/lastseen`)
      .send({ userId: 'bob', messageId })
      .expect(200);

    expect(lastSeenRes.body.lastSeen.messageId).toBe(messageId);
    expect(lastSeenRes.body.lastSeen.userId).toBe('bob');

    const fetchedLastSeen = await request(app)
      .get(`/chat/${chatId}/lastseen/bob`)
      .expect(200);
    expect(fetchedLastSeen.body.lastSeen.messageId).toBe(messageId);
  });

  it('lists user chats with member IDs from relational DB', async () => {
    await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'bob' })
      .expect(201);

    await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'carol' })
      .expect(201);

    const aliceChats = await request(app).get('/user/alice/chats').expect(200);
    expect(aliceChats.body.chats).toHaveLength(2);
    expect(aliceChats.body.chats[0].memberIds).toContain('alice');

    const bobChats = await request(app).get('/user/bob/chats').expect(200);
    expect(bobChats.body.chats).toHaveLength(1);
    expect(bobChats.body.chats[0].memberIds).toEqual(['alice', 'bob']);
  });

  it('supports bonus group chat creation and member management', async () => {
    const groupRes = await request(app)
      .post('/chat/group')
      .send({
        name: 'Engineering',
        creatorId: 'alice',
        memberIds: ['bob'],
      })
      .expect(201);

    const chatId = groupRes.body.chatId as string;
    expect(groupRes.body.chat.type).toBe('group');
    expect(groupRes.body.chat.memberIds).toEqual(['alice', 'bob']);

    // Non-admin cannot add members
    await request(app)
      .post(`/chat/${chatId}/members`)
      .send({ requesterId: 'bob', userId: 'carol' })
      .expect(403);

    // Admin adds carol
    const addRes = await request(app)
      .post(`/chat/${chatId}/members`)
      .send({ requesterId: 'alice', userId: 'carol' })
      .expect(200);
    expect(addRes.body.chat.memberIds).toEqual(['alice', 'bob', 'carol']);

    // Admin removes bob
    const removeRes = await request(app)
      .delete(`/chat/${chatId}/members/bob`)
      .send({ requesterId: 'alice' })
      .expect(200);
    expect(removeRes.body.chat.memberIds).toEqual(['alice', 'carol']);
  });

  it('supports bonus message edit and delete by sender only', async () => {
    const chatRes = await request(app)
      .post('/chat/create')
      .send({ userAId: 'alice', userBId: 'bob' })
      .expect(201);
    const chatId = chatRes.body.chatId as string;

    const msgRes = await request(app)
      .post(`/chat/${chatId}/message/send`)
      .send({ senderId: 'alice', text: 'Original text' })
      .expect(201);
    const messageId = msgRes.body.message.id as string;

    // Bob cannot edit Alice's message
    await request(app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .send({ senderId: 'bob', text: 'Hacked' })
      .expect(403);

    // Alice edits her message
    const edited = await request(app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .send({ senderId: 'alice', text: 'Edited text' })
      .expect(200);
    expect(edited.body.message.text).toBe('Edited text');
    expect(edited.body.message.isEdited).toBe(true);

    // Alice deletes her message
    const deleted = await request(app)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .send({ senderId: 'alice' })
      .expect(200);
    expect(deleted.body.message.isDeleted).toBe(true);
    expect(deleted.body.message.text).toBe('');

    // Cannot edit a deleted message
    await request(app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .send({ senderId: 'alice', text: 'Too late' })
      .expect(403);
  });
});
