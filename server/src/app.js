import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import notesRoutes from './routes/notes.js';
import courseRoutes from './routes/courses.js';
import announcementRoutes from './routes/announcements.js';
import dashboardRoutes from './routes/dashboard.js';
import videosRoutes from './routes/videos.js';

const app = express();
app.set('trust proxy', 1);
const configuredOriginName = process.env.CLIENT_URLS?.trim()
  ? 'CLIENT_URLS'
  : process.env.CLIENT_URL?.trim()
    ? 'CLIENT_URL'
    : process.env.CLIENT_ORIGIN?.trim()
      ? 'CLIENT_ORIGIN'
      : null;
const configuredClientOrigins = configuredOriginName
  ? process.env[configuredOriginName]
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
  : [];
if (process.env.NODE_ENV === 'production' && configuredClientOrigins.length === 0) {
  throw new Error('Set CLIENT_URLS, CLIENT_URL, or CLIENT_ORIGIN on the backend service');
}

function normalizeOrigin(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('CLIENT_URL must contain only the frontend origin, without a path');
  }
  return url.origin;
}

const configuredOrigins = configuredClientOrigins.map(normalizeOrigin);
if (
  process.env.NODE_ENV === 'production' &&
  configuredOrigins.some((origin) =>
    ['localhost', '127.0.0.1', '::1'].includes(new URL(origin).hostname),
  )
) {
  throw new Error('Production CORS origin cannot be localhost; set the frontend URL on the backend service');
}

const allowedOrigins = [...new Set([
  ...configuredOrigins,
  ...(process.env.NODE_ENV === 'production'
    ? []
    : ['http://localhost:5174', 'http://127.0.0.1:5174']),
])];

console.info(`[CORS] Configured origin variable: ${configuredOriginName || '(not set)'}`);
console.info(`[CORS] Configured frontend origins: ${configuredOrigins.join(', ') || '(not set)'}`);
console.info(`[CORS] Allowed origins: ${allowedOrigins.join(', ') || '(none)'}`);

const corsOptions = {
  origin: (origin, callback) => {
    console.info(`[CORS] Incoming Origin: ${origin || '(none)'}`);
    let isLocalDevTunnel = false;
    if (process.env.NODE_ENV !== 'production' && origin) {
      try {
        const originUrl = new URL(origin);
        isLocalDevTunnel =
          originUrl.protocol === 'https:' &&
          originUrl.hostname.endsWith('.devtunnels.ms');
      } catch {
        isLocalDevTunnel = false;
      }
    }
    if (!origin || allowedOrigins.includes(origin) || isLocalDevTunnel) {
      return callback(null, true);
    }
    console.warn(`[CORS] Rejected Origin: ${origin}; allowed: ${allowedOrigins.join(', ') || '(none)'}`);
    const error = new Error(`Origin not allowed by CORS: ${origin}`);
    error.status = 403;
    error.code = 'CORS_ORIGIN_REJECTED';
    return callback(error);
  },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Retry-After'],
  credentials: true,
};

app.use(cors(corsOptions));
app.use(helmet({
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api/dashboard', dashboardRoutes);
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  skip: (req) =>
    req.path === '/api/health' ||
    req.path === '/api/admin/videos/chunks' ||
    req.path.startsWith('/api/videos/'),
}));
app.get('/api/health', (_, res) => res.status(200).json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/videos', videosRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api', (_, res) => res.status(404).json({ message: 'API endpoint not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  const errorStatus = Number(err.status || err.statusCode);
  const status = Number.isInteger(errorStatus) && errorStatus >= 400 && errorStatus <= 599
    ? errorStatus
    : 500;
  const message = status >= 500
    ? (process.env.NODE_ENV !== 'production' && err.expose
      ? err.message
      : 'Server error')
    : err.message || 'Request failed';
  res.status(status).json({ message });
});
export default app;
