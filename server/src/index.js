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

// Error handlers
const { errorHandler, notFound } = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 4000;

// ──────────────────────────────────────────────────────────────────────────────
// Security & Compression Middleware
// ──────────────────────────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

app.use(compression());

app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = [
      process.env.CLIENT_URL || 'http://localhost:3000',
      'http://localhost:3000',
      'http://localhost:4173', // Vite preview
    ];
    // Allow Firebase Hosting domains
    if (!origin || allowedOrigins.includes(origin) || /\.web\.app$/.test(origin) || /\.firebaseapp\.com$/.test(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: Origin ${origin} not allowed.`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ──────────────────────────────────────────────────────────────────────────────
// Rate Limiting
// ──────────────────────────────────────────────────────────────────────────────
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'RATE_LIMIT', message: 'Too many requests. Please slow down.' },
});

const debateStartLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20, // 20 debate starts per hour per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'RATE_LIMIT', message: 'Too many debate starts. Try again later.' },
  keyGenerator: (req) => req.user?.uid || req.ip,
});

app.use(generalLimiter);

// ──────────────────────────────────────────────────────────────────────────────
// Body Parsing & Logging
// ──────────────────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ──────────────────────────────────────────────────────────────────────────────
// Health Check (for Cloud Run health probe)
// ──────────────────────────────────────────────────────────────────────────────
app.get(['/health', '/api/health'], (req, res) => {
  res.json({
    status: 'ok',
    service: 'debateco-api',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV,
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// API Routes
// ──────────────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/debate', debateStartLimiter, debateRoutes);
app.use('/api/report', reportRoutes);
app.use('/api/user', userRoutes);

// ──────────────────────────────────────────────────────────────────────────────
// Error Handling (must be last)
// ──────────────────────────────────────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ──────────────────────────────────────────────────────────────────────────────
// Start Server
// ──────────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════╗
║   DebateCo API Server                    ║
║   Port: ${PORT}                              ║
║   Env:  ${(process.env.NODE_ENV || 'development').padEnd(10)}                    ║
║   GCP Project: ${(process.env.FIREBASE_PROJECT_ID || 'not-set').padEnd(25)}║
╚══════════════════════════════════════════╝
  `);
});

module.exports = app;
