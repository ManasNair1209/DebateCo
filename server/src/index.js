/**
 * DebateCo - Express Server Entry Point
 * Cloud Run compatible — listens on PORT env var.
 */
'use strict';
const path = require('path');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

// Initialize Firebase Admin immediately at startup
const { getFirebaseApp } = require('./config/firebase');
getFirebaseApp();

// Routes
const authRoutes = require('./routes/auth.routes');
const debateRoutes = require('./routes/debate.routes');
const reportRoutes = require('./routes/report.routes');
const userRoutes = require('./routes/user.routes');
const publicRoutes = require('./routes/public.routes');

// Error handlers
const { errorHandler, notFound } = require('./middleware/errorHandler');
const { stopAllEngines } = require('./services/debateEngine');

const app = express();
const PORT = process.env.PORT || 4000;

// Cloud Run terminates TLS at one proxy hop; needed for correct client IPs in rate limiting.
app.set('trust proxy', 1);

// ──────────────────────────────────────────────────────────────────────────────
// Security & Compression Middleware
// ──────────────────────────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

app.use(compression());

// Exact-match allow-list: configured client URL(s), this project's Firebase Hosting
// domains, and local dev origins. Never a wildcard over all *.web.app sites.
const allowedOrigins = new Set([
  ...(process.env.CLIENT_URL || '').split(',').map((s) => s.trim()).filter(Boolean),
  ...(process.env.FIREBASE_PROJECT_ID
    ? [`https://${process.env.FIREBASE_PROJECT_ID}.web.app`, `https://${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`]
    : []),
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000', 'http://localhost:4173']),
]);

app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ──────────────────────────────────────────────────────────────────────────────
// Rate Limiting (per-route AI limits live in the route modules, keyed by user)
// ──────────────────────────────────────────────────────────────────────────────
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'RATE_LIMIT', message: 'Too many requests. Please slow down.' },
});

app.use(generalLimiter);

// ──────────────────────────────────────────────────────────────────────────────
// Body Parsing & Logging
// ──────────────────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '256kb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ──────────────────────────────────────────────────────────────────────────────
// Health Check (for Cloud Run health probe)
// ──────────────────────────────────────────────────────────────────────────────
app.get(['/health', '/api/health'], (req, res) => {
  res.json({
    status: 'ok',
    service: 'debateco-api',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// API Routes
// ──────────────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/debate', debateRoutes);
app.use('/api/report', reportRoutes);
app.use('/api/user', userRoutes);
app.use('/api/public', publicRoutes);

// ──────────────────────────────────────────────────────────────────────────────
// Error Handling (must be last)
// ──────────────────────────────────────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ──────────────────────────────────────────────────────────────────────────────
// Start Server (skipped when imported by tests)
// ──────────────────────────────────────────────────────────────────────────────
if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`DebateCo API listening on :${PORT} (${process.env.NODE_ENV || 'development'})`);
  });

  // Cloud Run sends SIGTERM before shutdown: stop headless loops and drain connections.
  process.on('SIGTERM', () => {
    console.log('SIGTERM received: shutting down.');
    stopAllEngines();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}

module.exports = app;
