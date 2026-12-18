import './config/env.js';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import app from './app.js';
import connectDB from './config/db.js';
import { setupInterviewSockets } from './sockets/interviewSocket.js';
import { startReminderWorker } from './jobs/reminderWorker.js';

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);

const allowedOrigins = (process.env.CORS_ORIGINS || process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const io = new SocketIOServer(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

setupInterviewSockets(io);

async function startServer() {
  try {
    await connectDB();
    startReminderWorker();
    server.listen(PORT, () => {
      console.log(`InterviewHub Server running on http://localhost:${PORT}`);
      console.log(`API Endpoint: http://localhost:${PORT}/api/v1`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

startServer();
