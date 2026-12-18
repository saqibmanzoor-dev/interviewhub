import mongoose from 'mongoose';

let inFlightConnect = null;

function sanitizeUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.includes('@') ? uri.replace(/:([^:@]+)@/, ':****@') : uri;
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

  inFlightConnect = mongoose
    .connect(finalUri, {
      serverSelectionTimeoutMS: isServerless ? 4000 : 6000
    })
    .then((conn) => {
      console.log(`[DB] Connected to MongoDB at ${safeUri}`);
      return conn;
    })
    .catch((err) => {
      console.error(`[DB] Failed to connect to MongoDB at ${safeUri}: ${err.message}`);
      throw err;
    })
    .finally(() => {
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
      message: 'Database is currently unavailable. Please retry shortly.'
    });
  }
}

export default connectDB;
