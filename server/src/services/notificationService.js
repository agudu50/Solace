import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { query, usePostgres, readTable, writeTable } from '../db/db.js';

/**
 * In-app notifications (e.g. "your report SOL-7K2QXP was resolved").
 *
 * Delivery is two-step on purpose: `notificationEvents` emits only the wallet
 * address, and the credit SSE stream (public by address) forwards a content-free
 * `notify` ping. The browser then fetches the actual notifications with its
 * authenticated session, so nothing private travels over the public stream.
 */
export const notificationEvents = new EventEmitter();
notificationEvents.setMaxListeners(0);

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);

export async function createNotification({ walletAddress = null, userId = null, type, title, body = null, link = null, meta = null }) {
  if (!walletAddress && !userId) return null;
  const row = {
    id: `ntf_${crypto.randomBytes(10).toString('hex')}`,
    wallet_address: clip(walletAddress, 56),
    user_id: clip(userId, 64),
    type: clip(type, 48) || 'info',
    title: clip(title, 256) || 'Notification',
    body: clip(body, 4000),
    link: clip(link, 512),
    meta: meta || null,
    read_at: null,
    created_at: new Date().toISOString(),
  };

  if (usePostgres) {
    await query(
      `INSERT INTO notifications (id, wallet_address, user_id, type, title, body, link, meta, read_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9)`,
      [row.id, row.wallet_address, row.user_id, row.type, row.title, row.body, row.link, row.meta ? JSON.stringify(row.meta) : null, row.created_at],
    );
  } else {
    const all = readTable('notifications');
    all.push(row);
    writeTable('notifications', all.slice(-5000));
  }

  if (row.wallet_address) notificationEvents.emit('new', { walletAddress: row.wallet_address });
  return row;
}

function ownerFilter({ walletAddress, userId }) {
  return (n) => (walletAddress && n.wallet_address === walletAddress) || (userId && n.user_id === userId);
}

export async function listNotifications({ walletAddress = null, userId = null, limit = 50 }) {
  if (!walletAddress && !userId) return { items: [], unread: 0 };
  if (usePostgres) {
    const res = await query(
      `SELECT * FROM notifications WHERE (wallet_address = $1 OR user_id = $2) ORDER BY created_at DESC LIMIT $3`,
      [walletAddress, userId, limit],
    );
    const unread = await query(
      `SELECT count(*)::int AS n FROM notifications WHERE (wallet_address = $1 OR user_id = $2) AND read_at IS NULL`,
      [walletAddress, userId],
    );
    return { items: res.rows, unread: unread.rows[0]?.n || 0 };
  }
  const mine = readTable('notifications')
    .filter(ownerFilter({ walletAddress, userId }))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return { items: mine.slice(0, limit), unread: mine.filter((n) => !n.read_at).length };
}

/** Mark the caller's notifications read: specific ids, or all when `ids` is empty. */
export async function markNotificationsRead({ walletAddress = null, userId = null, ids = [] }) {
  const now = new Date().toISOString();
  const list = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string').slice(0, 200) : [];
  if (usePostgres) {
    if (list.length) {
      await query(
        `UPDATE notifications SET read_at = $3 WHERE (wallet_address = $1 OR user_id = $2) AND id = ANY($4) AND read_at IS NULL`,
        [walletAddress, userId, now, list],
      );
    } else {
      await query(`UPDATE notifications SET read_at = $3 WHERE (wallet_address = $1 OR user_id = $2) AND read_at IS NULL`, [
        walletAddress,
        userId,
        now,
      ]);
    }
    return;
  }
  const all = readTable('notifications');
  const own = ownerFilter({ walletAddress, userId });
  for (const n of all) {
    if (own(n) && !n.read_at && (!list.length || list.includes(n.id))) n.read_at = now;
  }
  writeTable('notifications', all);
}
