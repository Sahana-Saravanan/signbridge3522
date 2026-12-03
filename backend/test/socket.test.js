import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { registerSocketHandlers } from '../src/socket/index.js';

process.env.JWT_SECRET ||= 'signbridge-test-secret';

function createSocketHarness() {
  const connections = [];
  const rooms = new Map();
  const io = {
    on(event, handler) {
      if (event === 'connection') this.connectionHandler = handler;
    },
    in(room) {
      return { fetchSockets: async () => [...(rooms.get(room) || [])] };
    },
  };
  registerSocketHandlers(io);

  function connect(id, token = jwt.sign({ sub: id }, process.env.JWT_SECRET)) {
    const handlers = new Map();
    const socket = {
      id,
      handshake: { auth: token ? { token } : {} },
      data: {},
      rooms: new Set([id]),
      outbound: [],
      connected: true,
      on(event, handler) { handlers.set(event, handler); },
      emit(event, payload) { socket.outbound.push({ event, payload }); },
      disconnect() { socket.connected = false; },
      async join(room) {
        socket.rooms.add(room);
        if (!rooms.has(room)) rooms.set(room, []);
        rooms.get(room).push(socket);
      },
      leave(room) {
        socket.rooms.delete(room);
        rooms.set(room, (rooms.get(room) || []).filter(member => member !== socket));
      },
      to(room) {
        return {
          emit(event, payload) {
            for (const member of rooms.get(room) || []) {
              if (member !== socket) member.outbound.push({ event, payload });
            }
          },
        };
      },
      trigger(event, ...args) { return handlers.get(event)?.(...args); },
    };
    connections.push(socket);
    io.connectionHandler(socket);
    return socket;
  }
  return { connect };
}

test('call rooms admit two participants, relay signaling, and notify on leave', async () => {
  const { connect } = createSocketHarness();
  const first = connect('first');
  const second = connect('second');
  const third = connect('third');
  let firstJoin;
  let secondJoin;
  let thirdJoin;

  await first.trigger('call:join', { callId: 'room-1' }, result => { firstJoin = result; });
  await second.trigger('call:join', { callId: 'room-1' }, result => { secondJoin = result; });
  await third.trigger('call:join', { callId: 'room-1' }, result => { thirdJoin = result; });

  assert.deepEqual(firstJoin, { ok: true, callId: 'room-1', participantCount: 1 });
  assert.deepEqual(secondJoin, { ok: true, callId: 'room-1', participantCount: 2 });
  assert.equal(first.outbound.some(item => item.event === 'call:user-joined'), true);
  assert.equal(thirdJoin.ok, false);

  const offer = { type: 'offer', sdp: 'test-sdp' };
  first.trigger('webrtc:offer', { callId: 'room-1', payload: offer });
  assert.deepEqual(second.outbound.find(item => item.event === 'webrtc:offer').payload.payload, offer);
  third.trigger('webrtc:offer', { callId: 'room-1', payload: offer });
  assert.equal(third.outbound.some(item => item.event === 'webrtc:offer'), false);

  first.trigger('call:leave', { callId: 'room-1' });
  assert.equal(second.outbound.some(item => item.event === 'call:user-left'), true);
});

test('socket connections reject missing, invalid, and expired JWTs', () => {
  const { connect } = createSocketHarness();
  const expiredToken = jwt.sign({ sub: 'expired' }, process.env.JWT_SECRET, { expiresIn: '-1s' });
  const invalidSockets = [
    connect('missing-token', null),
    connect('invalid-token', 'not-a-jwt'),
    connect('expired-token', expiredToken),
  ];

  for (const socket of invalidSockets) {
    assert.equal(socket.connected, false);
    assert.equal(socket.outbound.some(item => item.event === 'auth:error'), true);
    assert.equal(socket.rooms.size, 1);
  }
});
