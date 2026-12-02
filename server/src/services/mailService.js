import nodemailer from 'nodemailer';

/**
 * Outgoing email over SMTP. Configure in server/.env:
 *   SMTP_HOST, SMTP_PORT (587 or 465), SMTP_USER, SMTP_PASS,
 *   MAIL_FROM (e.g. "Solace Support <support@yourdomain.com>"), APP_URL (link target)
 * Without SMTP_HOST, sends are skipped and the reason is returned, so the admin
 * console can show that the email was not delivered.
 */
let transporter = null;

function getTransporter() {
  if (!process.env.SMTP_HOST) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export const isEmailConfigured = () => Boolean(process.env.SMTP_HOST);

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const isValidEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) && v.length <= 256;

/**
 * Tell the reporter their issue was resolved.
 * @returns {Promise<string>} status for the admin console: 'sent', 'skipped: …' or 'failed: …'
 */
export async function sendIssueResolvedEmail(issue) {
  if (!issue?.email || !isValidEmail(issue.email)) return 'skipped: no valid email on report';
  const t = getTransporter();
  if (!t) return 'skipped: SMTP not configured';

  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const ticket = issue.ticket || issue.id;
  const subject = `[${ticket}] Resolved: ${issue.title}`;
  const text = [
    'Hi,',
    '',
    `Your report ${ticket} has been resolved.`,
    '',
    `Report: ${issue.title}`,
    `Resolution: ${issue.resolution_note || 'Resolved by the Solace team.'}`,
    '',
    `See all your reports: ${appUrl}/support`,
    '',
    'If the problem is still happening, reply to this email or file a new report and mention the ticket id.',
    '',
    'Solace',
  ].join('\n');
  const html = `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
    <div style="padding:24px 0 8px">
      <span style="display:inline-block;background:#fdda24;color:#0f172a;font-weight:700;font-size:12px;padding:4px 10px;border-radius:999px">${esc(ticket)}</span>
    </div>
    <h2 style="margin:8px 0 4px;font-size:20px">Your report has been resolved</h2>
    <p style="margin:0 0 16px;color:#475569;font-size:14px">${esc(issue.title)}</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;font-size:14px;line-height:1.6">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#64748b;margin-bottom:6px">Resolution</div>
      ${esc(issue.resolution_note || 'Resolved by the Solace team.').replace(/\n/g, '<br/>')}
    </div>
    <p style="margin:20px 0">
      <a href="${esc(appUrl)}/support" style="background:#0f172a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-size:14px;font-weight:600">View my reports</a>
    </p>
    <p style="color:#64748b;font-size:12px">Still seeing the problem? Reply to this email or file a new report and mention ${esc(ticket)}.</p>
  </div>`;

  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: issue.email.trim(),
      subject,
      text,
      html,
    });
    return 'sent';
  } catch (err) {
    console.warn(`[Mail] Could not send resolution email for ${ticket}: ${err.message}`);
    return `failed: ${String(err.message).slice(0, 100)}`;
  }
}

/**
 * Email a 6-digit password reset code.
 * @returns {Promise<string>} 'sent', 'skipped: …' or 'failed: …'
 */
export async function sendPasswordResetCode({ email, name, code }) {
  if (!isValidEmail(email)) return 'skipped: invalid email';
  const t = getTransporter();
  if (!t) return 'skipped: SMTP not configured';
  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const hello = name ? `Hi ${name},` : 'Hi,';
  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: email.trim(),
      subject: `Your Solace password reset code: ${code}`,
      text: [
        hello,
        '',
        `Your password reset code is: ${code}`,
        '',
        'It expires in 15 minutes. Enter it on the reset page:',
        `${appUrl}/forgot-password`,
        '',
        "If you didn't ask to reset your password, you can ignore this email; your password won't change.",
        '',
        'Solace',
      ].join('\n'),
      html: `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;color:#0f172a">
    <h2 style="margin:24px 0 6px;font-size:20px">Reset your Solace password</h2>
    <p style="margin:0 0 18px;color:#475569;font-size:14px">${esc(hello)} use this code to choose a new password. It expires in 15 minutes.</p>
    <div style="font-size:32px;letter-spacing:8px;font-weight:700;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;text-align:center">${esc(code)}</div>
    <p style="margin:20px 0"><a href="${esc(appUrl)}/forgot-password" style="background:#0f172a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-size:14px;font-weight:600">Open the reset page</a></p>
    <p style="color:#64748b;font-size:12px">If you didn't ask to reset your password, ignore this email; your password won't change.</p>
  </div>`,
    });
    return 'sent';
  } catch (err) {
    console.warn(`[Mail] Could not send password reset code: ${err.message}`);
    return `failed: ${String(err.message).slice(0, 100)}`;
  }
}
