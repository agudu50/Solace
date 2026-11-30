import { Router } from 'express';
import { authenticate, requireAuth } from '../middleware/authMiddleware.js';
import { createIssue, listIssuesForReporter } from '../services/issueService.js';
import { listNotifications, markNotificationsRead } from '../services/notificationService.js';
import { isValidEmail } from '../services/mailService.js';
import { getCommunityStats, recordHeartbeat } from '../services/telemetryService.js';

const router = Router();

// Optional auth (attaches req.user when a session exists, never blocks) is applied
// per route: this router is mounted at /api, so router.use() would run it for
// every API request that passes through.

/**
 * Presence heartbeat from an open tab.
 * POST /api/presence  { visitorId, clientId, path }
 */
router.post('/presence', authenticate, (req, res) => {
  const { visitorId, clientId, path } = req.body || {};
  recordHeartbeat(visitorId, { path, user: req.user, clientId });
  res.status(204).end();
});

/**
 * Public community & traffic stats for the landing page.
 * GET /api/community-stats
 */
router.get('/community-stats', async (_req, res) => {
  try {
    const stats = await getCommunityStats();
    res.json({ success: true, ...stats });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not load community stats.' });
  }
});

// Tiny in-memory limiter for public reports: 5 per IP per 10 minutes.
const reportHits = new Map();
function allowReport(ip) {
  const now = Date.now();
  const hits = (reportHits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (hits.length >= 5) return false;
  hits.push(now);
  reportHits.set(ip, hits);
  return true;
}

/**
 * User-reported problem.
 * POST /api/issues  { title, description, page, kind, context }
 */
router.post('/issues', authenticate, async (req, res) => {
  try {
    if (!allowReport(req.ip)) {
      return res.status(429).json({ success: false, error: 'Too many reports. Please try again in a few minutes.' });
    }
    const { title, description, page, kind, context, email } = req.body || {};
    if (!title || typeof title !== 'string' || title.trim().length < 3) {
      return res.status(400).json({ success: false, error: 'Please give the problem a short title.' });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ success: false, error: 'That email address does not look right.' });
    }
    const details = [description, context ? `\n---\nContext: ${String(context).slice(0, 1500)}` : '']
      .filter(Boolean)
      .join('');
    const issue = await createIssue({
      source: 'user',
      kind: ['bug', 'payment', 'account', 'audit', 'other'].includes(kind) ? kind : 'bug',
      severity: kind === 'payment' ? 'high' : 'medium',
      title: title.trim(),
      description: details || null,
      page,
      walletAddress: req.user?.address || null,
      email: (email && email.trim()) || req.user?.email || null,
    });
    res.status(201).json({ success: true, id: issue.id, ticket: issue.ticket });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not file the report right now.' });
  }
});

/**
 * The signed-in user's own reports.
 * GET /api/issues/mine
 */
router.get('/issues/mine', requireAuth, async (req, res) => {
  try {
    const issues = await listIssuesForReporter(req.user.address);
    res.json({ success: true, issues });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not load your reports.' });
  }
});

/**
 * Notifications for the signed-in user.
 * GET  /api/notifications              -> { items, unread }
 * POST /api/notifications/read { ids? } -> marks given ids (or all) read
 */
router.get('/notifications', requireAuth, async (req, res) => {
  try {
    const data = await listNotifications({ walletAddress: req.user.address, userId: req.user.id });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not load notifications.' });
  }
});

router.post('/notifications/read', requireAuth, async (req, res) => {
  try {
    await markNotificationsRead({ walletAddress: req.user.address, userId: req.user.id, ids: req.body?.ids || [] });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not update notifications.' });
  }
});

export default router;
