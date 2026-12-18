import mongoose from 'mongoose';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import net from 'net';

let inFlightConnect = null;

function sanitizeUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.includes('@') ? uri.replace(/:([^:@]+)@/, ':****@') : uri;
}

function isLocalMongoUri(uri) {
  return /^mongodb:\/\/(127\.0\.0\.1|localhost)(:27017)?(\/|$)/i.test(uri);
}

function isPortInUse(port = 27017) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(500);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => resolve(false));
    socket.connect(port, '127.0.0.1');
  });
}

function findLocalMongodBinary() {
  if (process.env.MONGOD_BIN && fs.existsSync(process.env.MONGOD_BIN)) {
    return process.env.MONGOD_BIN;
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'mongodb-binaries');
  if (fs.existsSync(cacheDir)) {
    const match = fs.readdirSync(cacheDir).find((name) => name.startsWith('mongod'));
    if (match) {
      return path.join(cacheDir, match);
    }
  }
  return null;
}

async function ensureLocalMongoDaemon() {
  if (await isPortInUse(27017)) return true;

  const mongodBin = findLocalMongodBinary();
  if (!mongodBin) return false;

  const dataDir = process.env.MONGO_DATA_DIR || path.join(os.homedir(), 'mongodb-data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  console.log(`[DB] Starting local mongod daemon (${path.basename(mongodBin)})...`);
  const proc = spawn(
    mongodBin,
    ['--port', '27017', '--dbpath', dataDir, '--bind_ip', '127.0.0.1', '--nounixsocket'],
    { detached: true, stdio: 'ignore' }
  );
  proc.unref();

  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (await isPortInUse(27017)) {
      console.log('[DB] Local mongod is listening on 127.0.0.1:27017');
      return true;
    }
  }
  return false;
}

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (inFlightConnect) {
    return inFlightConnect;
  }

  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const uri = process.env.MONGODB_URI?.trim();

  if (!uri && isServerless) {
    throw new Error('MONGODB_URI environment variable is not configured.');
  }

  const finalUri = uri || 'mongodb://127.0.0.1:27017/interviewhub';
  const safeUri = sanitizeUri(finalUri);

  inFlightConnect = (async () => {
    try {
      const conn = await mongoose.connect(finalUri, {
        serverSelectionTimeoutMS: isServerless ? 4000 : 3000
      });
      console.log(`[DB] Connected to MongoDB at ${safeUri}`);
      return conn;
    } catch (err) {
      if (!isServerless && process.env.NODE_ENV !== 'production' && isLocalMongoUri(finalUri)) {
        const started = await ensureLocalMongoDaemon();
        if (started) {
          const conn = await mongoose.connect(finalUri, { serverSelectionTimeoutMS: 5000 });
          console.log(`[DB] Connected to local MongoDB at ${safeUri}`);
          return conn;
        }
      }
      console.error(`[DB] Failed to connect to MongoDB at ${safeUri}: ${err.message}`);
      throw err;
    }
  })().finally(() => {
    inFlightConnect = null;
  });

  return inFlightConnect;
}

export async function ensureDBConnected(_req, res, next) {
  if (mongoose.connection.readyState === 1) {
    return next();
  }

  try {
    await connectDB();
    return next();
  } catch {
    return res.status(503).json({
      success: false,
      message: 'Database is currently unavailable. Please verify MongoDB is running and MONGODB_URI is configured.'
    });
  }
}

export default connectDB;
