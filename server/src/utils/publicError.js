/**
 * Turn an internal error into a message that is safe to show users.
 * Database and network failures (credentials, connection, SQL) are logged on the
 * server but never echoed to the browser: they reveal internals such as the
 * database user and mean nothing to the person using the app.
 */
const INTERNAL = /password authentication failed|no pg_hba|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|connection terminated|timeout exceeded when trying to connect|relation ".*" does not exist|column ".*" does not exist|syntax error at or near|neondb|postgres|duplicate key value/i;

export function publicError(err, fallback = 'Something went wrong. Please try again.') {
  const msg = (err && err.message) || '';
  if (!msg || INTERNAL.test(msg)) {
    if (msg) console.error('[!] Internal error hidden from client:', msg);
    return /password authentication|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|connection|connect/i.test(msg)
      ? 'The service is temporarily unavailable. Please try again in a few minutes.'
      : fallback;
  }
  return msg;
}
