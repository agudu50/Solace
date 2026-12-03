import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import auditRoutes from './routes/auditRoutes.js';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import { initDb } from './db/db.js';
import publicRoutes from './routes/publicRoutes.js';
import { recordRequest, routeKey } from './services/telemetryService.js';
import { publicError } from './utils/publicError.js';
import { createIssue } from './services/issueService.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Initialize Database (Neon PostgreSQL with resilient fallback).
// Awaited on purpose: if requests were accepted while Postgres is still
// connecting, they'd be written to the local file store and later reads would
// go to Postgres (e.g. "Authentication challenge not found or expired").
await initDb().catch((err) => console.error('[!] Database initialization error:', err));

// Middleware
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow local development and netlify previews
      callback(null, true);
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Live Terminal Request Logger (logs method, path, 200 OK, latency)
app.use((req, res, next) => {
  const start = Date.now();
  const timestamp = new Date().toLocaleTimeString();

  // Remember the error message a handler sends, so a 5xx can be filed as an issue.
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && body.error) res.locals.errorMessage = String(body.error);
    return sendJson(body);
  };

  res.on('finish', () => {
    const duration = Date.now() - start;
    const statusCode = res.statusCode;

    // Live metrics for the admin console
    recordRequest({ url: req.originalUrl, status: statusCode, ms: duration });

    // Auto-file server errors (grouped by route + message) into the issues queue
    if (statusCode >= 500 && !req.originalUrl.startsWith('/api/issues')) {
      const route = routeKey(req.originalUrl);
      const message = res.locals.errorMessage || 'Unhandled server error';
      
      const friendlyTitles = {
        '/api/contract/record': 'Stellar Ledger Anchoring Failure',
        '/api/auth/challenge': 'Wallet Authentication Challenge Error',
        '/api/auth/verify': 'Wallet Signature Verification Failure',
        '/api/credits/balance': 'Credit Balance Lookup Failure',
        '/api/credits/consume': 'Prepaid Audit Credit Spend Failure',
        '/api/contract/fee': 'Soroban Fee Estimation Error',
        '/api/audit/run': 'Contract AST Audit Engine Failure',
      };
      
      let humanTitle = friendlyTitles[route];
      if (!humanTitle) {
        for (const [k, v] of Object.entries(friendlyTitles)) {
          if (route.startsWith(k)) {
            humanTitle = v;
            break;
          }
        }
      }

      const displayTitle = humanTitle
        ? `${humanTitle} (${statusCode})`
        : `${req.method} ${route} failed (${statusCode})`;

      createIssue({
        source: 'system',
        kind: 'server_error',
        severity: statusCode >= 503 ? 'critical' : 'high',
        title: displayTitle,
        description: message,
        page: req.originalUrl,
        walletAddress: req.user?.address || null,
        fingerprint: `${req.method} ${route} ${statusCode} ${message.slice(0, 120)}`,
      }).catch((e) => console.warn('[Issues] Could not record server error:', e.message));
    }

    // ANSI color definitions
    const green = '\x1b[32m';
    const yellow = '\x1b[33m';
    const red = '\x1b[31m';
    const cyan = '\x1b[36m';
    const magenta = '\x1b[35m';
    const gray = '\x1b[90m';
    const reset = '\x1b[0m';
    const bold = '\x1b[1m';

    let statusColor = green;
    let statusText = 'OK';
    if (statusCode >= 400 && statusCode < 500) {
      statusColor = yellow;
      statusText = statusCode === 400 ? 'Bad Request' : statusCode === 401 ? 'Unauthorized (Guest Session Check)' : statusCode === 404 ? 'Not Found' : statusCode === 403 ? 'Forbidden' : 'Client Error';
    } else if (statusCode >= 500) {
      statusColor = red;
      statusText = 'Server Error';
    }

    const methodColor = req.method === 'POST' ? cyan : magenta;

    console.log(
      `${gray}[${timestamp}]${reset} ${bold}${methodColor}${req.method.padEnd(5)}${reset} ${req.originalUrl.padEnd(25)} ${bold}${statusColor}${statusCode} ${statusText}${reset} ${gray}(${duration}ms)${reset}`
    );
  });

  next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', publicRoutes); // POST /api/presence, POST /api/issues
app.use('/api', auditRoutes);

// Root informational endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'Solace AI Security Audit Server',
    version: '0.2.0',
    authModel: 'Wallet-Only (Ed25519 Cryptographic Challenge)',
    endpoints: {
      health: 'GET /api/health',
      authChallenge: 'POST /api/auth/challenge',
      authVerify: 'POST /api/auth/verify',
      authMe: 'GET /api/auth/me',
      authLogout: 'POST /api/auth/logout',
      adminStats: 'GET /api/admin/stats',
      adminUsers: 'GET /api/admin/users',
      adminAudits: 'GET /api/admin/audits',
      adminPurchases: 'GET /api/admin/purchases',
      adminLogs: 'GET /api/admin/logs',
      audit: 'POST /api/audit',
    },
  });
});

// Unknown API routes: answer in JSON (Express's default is an HTML page, which the
// client can't parse and shows as "Unexpected token '<'").
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    error: `API route not found: ${req.method} ${req.originalUrl.split('?')[0]}`,
    code: 'ROUTE_NOT_FOUND',
  });
});

// Centralized error handler
app.use((err, req, res, next) => {
  console.error('[!] Server Error:', err);
  const status = err.statusCode || 500;
  res.status(status).json({
    success: false,
    error: publicError(err, 'Internal Server Error'),
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('='.repeat(60));
  console.log(`  SOLACE AI SECURITY SERVER RUNNING`);
  console.log(`  Port:    http://0.0.0.0:${PORT}`);
  console.log(`  Health:  /api/health`);
  console.log(`  Audit:   POST /api/audit`);
  console.log('='.repeat(60));
});

export default app;
