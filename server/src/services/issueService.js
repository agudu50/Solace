import crypto from 'node:crypto';
import { query, usePostgres, readTable, writeTable } from '../db/db.js';

/**
 * Issues: problems reported by users plus server errors captured automatically.
 * Repeats of the same unresolved system error are grouped by `fingerprint`
 * (occurrences++), so one failing endpoint doesn't flood the queue.
 */

export const ISSUE_STATUSES = ['open', 'in_progress', 'resolved'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);

/**
 * Public ticket id shown to users and admins, e.g. SOL-7K2QXP.
 * 6 characters from an alphabet without look-alikes (no 0/O, 1/I/L) gives
 * ~887M combinations; uniqueness is also enforced by a unique index.
 */
const TICKET_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newTicket(seed = null) {
  const bytes = seed ? crypto.createHash('sha256').update(seed).digest() : crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += TICKET_ALPHABET[bytes[i] % TICKET_ALPHABET.length];
  return `SOL-${out}`;
}

/** Give older issues (created before tickets existed) a stable ticket. */
async function backfillTickets(rows) {
  const missing = rows.filter((r) => !r.ticket);
  if (!missing.length) return rows;
  if (usePostgres) {
    for (const r of missing) {
      r.ticket = newTicket(r.id);
      try {
        await query('UPDATE issues SET ticket = $2 WHERE id = $1 AND ticket IS NULL', [r.id, r.ticket]);
      } catch (_) {
        r.ticket = newTicket();
        await query('UPDATE issues SET ticket = $2 WHERE id = $1 AND ticket IS NULL', [r.id, r.ticket]).catch(() => {});
      }
    }
  } else {
    const all = readTable('issues');
    for (const r of missing) {
      r.ticket = newTicket(r.id);
      const row = all.find((x) => x.id === r.id);
      if (row) row.ticket = r.ticket;
    }
    writeTable('issues', all);
  }
  return rows;
}

export async function createIssue({
  source,
  kind = 'bug',
  severity = 'medium',
  title,
  description = null,
  page = null,
  walletAddress = null,
  email = null,
  fingerprint = null,
}) {
  const now = new Date().toISOString();
  const sev = SEVERITIES.includes(severity) ? severity : 'medium';
  const row = {
    id: `iss_${crypto.randomBytes(10).toString('hex')}`,
    source: source === 'system' ? 'system' : 'user',
    kind: clip(kind, 48) || 'bug',
    severity: sev,
    title: clip(title, 256) || 'Untitled issue',
    description: clip(description, 5000),
    page: clip(page, 512),
    wallet_address: clip(walletAddress, 56),
    email: clip(email, 256),
    fingerprint: clip(fingerprint, 256),
    ticket: newTicket(),
  };

  if (usePostgres) {
    if (row.fingerprint) {
      const existing = await query(
        `UPDATE issues SET occurrences = occurrences + 1, last_seen_at = $2, updated_at = $2
         WHERE fingerprint = $1 AND status <> 'resolved' RETURNING *`,
        [row.fingerprint, now],
      );
      if (existing.rows[0]) return existing.rows[0];
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await query(
          `INSERT INTO issues (id, source, kind, severity, title, description, page, wallet_address, email, fingerprint,
                               occurrences, status, created_at, updated_at, last_seen_at, ticket)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,'open',$11,$11,$11,$12) RETURNING *`,
          [row.id, row.source, row.kind, row.severity, row.title, row.description, row.page, row.wallet_address, row.email, row.fingerprint, now, row.ticket],
        );
        return res.rows[0];
      } catch (err) {
        // Ticket collision (unique index): draw a new one and retry.
        if (attempt < 3 && /idx_issues_ticket|duplicate key/i.test(err.message)) {
          row.ticket = newTicket();
          continue;
        }
        throw err;
      }
    }
  }

  const issues = readTable('issues');
  if (row.fingerprint) {
    const dup = issues.find((i) => i.fingerprint === row.fingerprint && i.status !== 'resolved');
    if (dup) {
      dup.occurrences = (dup.occurrences || 1) + 1;
      dup.last_seen_at = now;
      dup.updated_at = now;
      writeTable('issues', issues);
      return dup;
    }
  }
  const full = { ...row, occurrences: 1, status: 'open', resolution_note: null, resolved_by: null, created_at: now, updated_at: now, last_seen_at: now };
  issues.push(full);
  writeTable('issues', issues);
  return full;
}

export async function listIssues({ status = null, limit = 200 } = {}) {
  if (usePostgres) {
    const res = status
      ? await query('SELECT * FROM issues WHERE status = $1 ORDER BY last_seen_at DESC LIMIT $2', [status, limit])
      : await query('SELECT * FROM issues ORDER BY last_seen_at DESC LIMIT $1', [limit]);
    return backfillTickets(res.rows);
  }
  return backfillTickets(
    readTable('issues')
      .filter((i) => !status || i.status === status)
      .sort((a, b) => new Date(b.last_seen_at) - new Date(a.last_seen_at))
      .slice(0, limit),
  );
}

/** Reports filed by one wallet (for the user's own "My reports" view). */
export async function listIssuesForReporter(walletAddress, limit = 100) {
  if (!walletAddress) return [];
  if (usePostgres) {
    const res = await query(
      `SELECT id, ticket, kind, severity, title, description, page, status, resolution_note, email, created_at, updated_at, resolved_at
       FROM issues WHERE wallet_address = $1 AND source = 'user' ORDER BY created_at DESC LIMIT $2`,
      [walletAddress, limit],
    );
    return backfillTickets(res.rows);
  }
  return backfillTickets(
    readTable('issues')
      .filter((i) => i.wallet_address === walletAddress && i.source === 'user')
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit),
  );
}

/** Record what happened to the "issue resolved" email (sent / skipped / failed: reason). */
export async function setIssueEmailStatus(id, emailStatus) {
  const v = clip(emailStatus, 128);
  if (usePostgres) {
    await query('UPDATE issues SET email_status = $2 WHERE id = $1', [id, v]);
    return;
  }
  const issues = readTable('issues');
  const issue = issues.find((i) => i.id === id);
  if (issue) {
    issue.email_status = v;
    writeTable('issues', issues);
  }
}

export async function getIssueById(id) {
  if (usePostgres) {
    const res = await query('SELECT * FROM issues WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] || null;
  }
  return readTable('issues').find((i) => i.id === id) || null;
}

export async function countOpenIssues() {
  if (usePostgres) {
    const res = await query(`SELECT status, count(*) FROM issues WHERE status <> 'resolved' GROUP BY status`);
    return res.rows.reduce((acc, r) => ({ ...acc, [r.status]: parseInt(r.count, 10) }), { open: 0, in_progress: 0 });
  }
  const issues = readTable('issues');
  return {
    open: issues.filter((i) => i.status === 'open').length,
    in_progress: issues.filter((i) => i.status === 'in_progress').length,
  };
}

export async function updateIssue(id, { status, note, actor }) {
  if (!ISSUE_STATUSES.includes(status)) throw new Error(`Status must be one of: ${ISSUE_STATUSES.join(', ')}`);
  const now = new Date().toISOString();
  const resolvedBy = status === 'resolved' ? clip(actor, 256) : null;
  const resolution = clip(note, 2000);

  if (usePostgres) {
    const res = await query(
      `UPDATE issues SET status = $2, resolution_note = COALESCE($3, resolution_note), resolved_by = $4, updated_at = $5,
              resolved_at = $6
       WHERE id = $1 RETURNING *`,
      [id, status, resolution, resolvedBy, now, status === 'resolved' ? now : null],
    );
    return res.rows[0] ? (await backfillTickets([res.rows[0]]))[0] : null;
  }
  const issues = readTable('issues');
  const issue = issues.find((i) => i.id === id);
  if (!issue) return null;
  issue.status = status;
  if (resolution) issue.resolution_note = resolution;
  issue.resolved_by = resolvedBy;
  issue.resolved_at = status === 'resolved' ? now : null;
  issue.updated_at = now;
  writeTable('issues', issues);
  return (await backfillTickets([issue]))[0];
}
