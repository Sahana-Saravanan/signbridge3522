import jwt from 'jsonwebtoken';

export function registerSocketHandlers(io) {
  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id}`);
    const token = socket.handshake.auth?.token;
    if (!token || !process.env.JWT_SECRET) {
      socket.emit('auth:error', { message: 'Authentication required' });
      socket.disconnect(true);
      return;
    }
    try { socket.data.user = jwt.verify(token, process.env.JWT_SECRET); }
    catch { socket.emit('auth:error', { message: 'Invalid or expired socket token' }); socket.disconnect(true); return; }
    socket.on('call:join', async ({ callId } = {}, acknowledge = () => {}) => {
      if (typeof callId !== 'string' || !callId.trim() || callId.length > 128) {
        acknowledge({ ok: false, message: 'A valid call ID is required' });
        return;
      }
      const room = callId.trim();
      const alreadyJoined = socket.rooms.has(room);
      try {
        const participants = await io.in(room).fetchSockets();
        if (!alreadyJoined && participants.length >= 2) {
          acknowledge({ ok: false, message: 'This call already has two participants' });
          return;
        }
        await socket.join(room);
        acknowledge({ ok: true, callId: room, participantCount: participants.length + (alreadyJoined ? 0 : 1) });
        if (!alreadyJoined) socket.to(room).emit('call:user-joined', { socketId: socket.id });
      } catch (error) {
        console.error(`Could not join call room ${room}:`, error.message);
        acknowledge({ ok: false, message: 'Could not join this call' });
      }
    });

    for (const event of ['webrtc:offer', 'webrtc:answer', 'webrtc:ice-candidate', 'caption:publish']) {
      socket.on(event, ({ callId, payload } = {}) => {
        if (typeof callId !== 'string' || !socket.rooms.has(callId) || !payload || typeof payload !== 'object') return;
        if (event === 'caption:publish' && (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 5000)) return;
        socket.to(callId).emit(event, { payload, from: socket.id });
      });
    }

    socket.on('call:leave', ({ callId } = {}) => {
      if (typeof callId !== 'string' || !socket.rooms.has(callId)) return;
      socket.leave(callId);
      socket.to(callId).emit('call:user-left', { socketId: socket.id });
    });
    for (const event of ['call:accept', 'call:reject']) {
      socket.on(event, ({ callId, payload } = {}) => {
        if (typeof callId !== 'string' || !socket.rooms.has(callId)) return;
        socket.to(callId).emit(event, { payload, from: socket.id });
      });
    }

    socket.on('disconnecting', () => {
      for (const room of socket.rooms) {
        if (room !== socket.id) socket.to(room).emit('call:user-left', { socketId: socket.id });
      }
    });
    socket.on('disconnect', () => console.log(`Socket disconnected: ${socket.id}`));
  });
}
