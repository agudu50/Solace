/**
 * Issues, presence and live metrics.
 * Public: reportIssue, sendHeartbeat. Admin-only (server enforces): the rest.
 */

const API_BASE_URL: string = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof window !== 'undefined') {
    const token = sessionStorage.getItem('solace_auth_token');
    if (token) h.Authorization = `Bearer ${token}`;
  }
  return h;
}

async function call<T>(path: string, init: RequestInit = {}, fallbackError = 'Request failed.'): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers: headers(), credentials: 'include' });
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok || (data as any).success === false) throw new Error((data as any).error || fallbackError);
  return data as T;
}

export type IssueStatus = 'open' | 'in_progress' | 'resolved';

export interface Issue {
  id: string;
  source: 'user' | 'system';
  kind: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  description: string | null;
  page: string | null;
  wallet_address: string | null;
  email: string | null;
  occurrences: number;
  status: IssueStatus;
  resolution_note: string | null;
  ticket?: string | null;
  email_status?: string | null;
  resolved_at?: string | null;
  resolved_by: string | null;
  created_at: string;
  updated_at: string;
  last_seen_at: string;
}

export interface Presence {
  online: number;
  signedIn: number;
  anonymous: number;
  byPage: { path: string; count: number }[];
  visitors: {
    id: string;
    path: string;
    wallet: string | null;
    email: string | null;
    role: string | null;
    sessionSeconds: number;
    lastSeenSecondsAgo: number;
  }[];
}

export interface Metrics {
  windowMinutes: number;
  requests: number;
  errors5xx: number;
  errors4xx: number;
  errorRate: number;
  latency: { p50: number; p95: number };
  perMinute: { requests: number; errors: number }[];
  topRoutes: { route: string; count: number; errors: number; avgMs: number }[];
  uptimeSeconds: number;
}

export async function reportIssue(input: {
  title: string;
  description?: string;
  kind?: string;
  page?: string;
  context?: string;
  /** Where to email the reporter when the issue is resolved. */
  email?: string;
}) {
  return call<{ id: string; ticket?: string }>('/api/issues', { method: 'POST', body: JSON.stringify(input) }, 'Could not send your report.');
}

export async function sendHeartbeat(visitorId: string, path: string, clientId?: string) {
  try {
    await fetch(`${API_BASE_URL}/api/presence`, {
      method: 'POST',
      headers: headers(),
      credentials: 'include',
      body: JSON.stringify({ visitorId, clientId: clientId || visitorId, path }),
      keepalive: true,
    });
  } catch (_) {
    /* presence is best-effort */
  }
}

export interface CommunityStats {
  visitors: number;
  members: number;
  online: number;
}

export async function fetchCommunityStats(): Promise<CommunityStats | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/community-stats`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.success) return null;
    return {
      visitors: Number(data.visitors) || 0,
      members: Number(data.members) || 0,
      online: Number(data.online) || 0,
    };
  } catch {
    return null;
  }
}

export async function fetchAdminIssues(status?: IssueStatus) {
  const q = status ? `?status=${status}` : '';
  return (await call<{ issues: Issue[] }>(`/api/admin/issues${q}`, {}, 'Failed to load issues.')).issues;
}

export async function updateAdminIssue(id: string, status: IssueStatus, note?: string) {
  return (
    await call<{ issue: Issue }>(
      `/api/admin/issues/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status, note }) },
      'Failed to update issue.',
    )
  ).issue;
}

export async function fetchAdminPresence() {
  return (await call<{ presence: Presence }>('/api/admin/presence', {}, 'Failed to load presence.')).presence;
}

export async function fetchAdminMetrics() {
  return (await call<{ metrics: Metrics }>('/api/admin/metrics', {}, 'Failed to load metrics.')).metrics;
}

/* ------------------------------------------------------------------ */
/* Notifications & the user's own reports                              */
/* ------------------------------------------------------------------ */

export interface AppNotification {
  id: string;
  type: 'issue_resolved' | 'issue_updated' | string;
  title: string;
  body: string | null;
  link: string | null;
  meta: { issueId?: string; ticket?: string; status?: string } | null;
  read_at: string | null;
  created_at: string;
}

export async function fetchNotifications(): Promise<{ items: AppNotification[]; unread: number }> {
  const data = await call<{ items: AppNotification[]; unread: number }>('/api/notifications', {}, 'Could not load notifications.');
  return { items: data.items || [], unread: data.unread || 0 };
}

export async function markNotificationsRead(ids: string[] = []) {
  return call('/api/notifications/read', { method: 'POST', body: JSON.stringify({ ids }) }, 'Could not update notifications.');
}

export interface MyIssue {
  id: string;
  ticket: string;
  kind: string;
  severity: string;
  title: string;
  description: string | null;
  page: string | null;
  status: 'open' | 'in_progress' | 'resolved';
  resolution_note: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export async function fetchMyIssues(): Promise<MyIssue[]> {
  const data = await call<{ issues: MyIssue[] }>('/api/issues/mine', {}, 'Could not load your reports.');
  return data.issues || [];
}
