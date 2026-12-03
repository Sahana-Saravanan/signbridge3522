import 'dotenv/config';
import http from 'http';
import app from './app.js';
import { Server } from 'socket.io';
import { connectDatabase } from './config/database.js';
import { registerSocketHandlers } from './socket/index.js';

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', methods: ['GET', 'POST'] }
});

registerSocketHandlers(io);

connectDatabase()
  .then(() => server.listen(PORT, () => console.log(`SignBridge API listening on ${PORT}`)))
  .catch((error) => {
    console.error('Database connection failed:', error.message);
    process.exit(1);
  });
