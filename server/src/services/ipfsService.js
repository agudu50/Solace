/**
 * IPFS copies of published audit reports.
 *
 * The fingerprint Solace records on Stellar is SHA-256(canonical public report).
 * An IPFS CIDv1 with the "raw" codec and a sha2-256 multihash is just an encoding
 * of that same hash, so the report's IPFS address can be derived from the on-chain
 * fingerprint alone: no contract change and nothing extra stored on the ledger.
 *
 *   cid = "b" + base32( 0x01 cidv1 | 0x55 raw | 0x12 sha2-256 | 0x20 len32 | digest )
 *
 * Anyone with the Stellar record can fetch https://<gateway>/ipfs/<cid>, hash the
 * bytes and compare with the fingerprint, independently of Solace's servers.
 *
 * Pinning (keeping the file online) uses Pinata when PINATA_JWT is set.
 */

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';
const GATEWAY = (process.env.IPFS_GATEWAY || 'https://ipfs.io').replace(/\/$/, '');

function base32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** CIDv1 (raw, sha2-256) for a 64-char hex SHA-256 digest. */
export function cidFromDigest(hexDigest) {
  if (!/^[a-f0-9]{64}$/.test(hexDigest || '')) throw new Error('A 64-character hex SHA-256 digest is required.');
  const bytes = Uint8Array.from([0x01, 0x55, 0x12, 0x20, ...Buffer.from(hexDigest, 'hex')]);
  return 'b' + base32(bytes);
}

export const gatewayUrl = (cid) => `${GATEWAY}/ipfs/${cid}`;

export const isIpfsConfigured = () => Boolean(process.env.PINATA_JWT);

async function pinataUpload(bytes, { type, filename, name }) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), filename);
  form.append('network', 'public');
  form.append('name', name);
  const res = await fetch('https://uploads.pinata.cloud/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.PINATA_JWT.trim()}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Pinata ${res.status} ${String(body?.error?.message || body?.error || body?.message || '').slice(0, 80)}`);
  }
  // Response shape differs between Pinata API versions; read the CID defensively.
  return body?.data?.cid || body?.cid || body?.IpfsHash || '';
}

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SEV_COLORS = {
  CRITICAL: ['#dc2626', '#fef2f2'],
  HIGH: ['#ea580c', '#fff7ed'],
  MEDIUM: ['#b45309', '#fffbeb'],
  LOW: ['#047857', '#ecfdf5'],
};

function verdict(score) {
  if (score <= 30) return ['Secure', '#059669', 'No issue blocks deployment.'];
  if (score <= 50) return ['Moderate risk', '#d97706', 'Fix the listed issues before going live.'];
  if (score <= 70) return ['High risk', '#ea580c', 'Significant issues; do not deploy as is.'];
  return ['Critical risk', '#dc2626', 'Funds or control are at direct risk. Do not deploy.'];
}

/**
 * A self-contained, human-readable HTML version of a published report (no scripts,
 * no external assets) so it reads well straight from any IPFS gateway. It embeds the
 * on-chain fingerprint and links to the raw data file whose hash matches it.
 */
export function renderReportHtml(report, { digest, dataCid, transactionHash, appUrl }) {
  const [vLabel, vColor, vNote] = verdict(Number(report.riskScore));
  const findings = Array.isArray(report.findings) ? report.findings : [];
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  findings.forEach((f) => {
    const k = String(f.severity).toUpperCase();
    counts[k in counts ? k : 'LOW'] += 1;
  });
  const date = new Date(report.auditedAt);
  const when = isNaN(date) ? esc(report.auditedAt) : date.toUTCString().replace(' GMT', ' UTC');
  const type = report.auditType === 'POST_DEPLOYMENT' ? 'Post-deployment' : 'Pre-deployment';
  const txUrl = transactionHash ? `https://stellar.expert/explorer/testnet/tx/${esc(transactionHash)}` : '';
  const pageUrl = appUrl ? `${appUrl.replace(/\/$/, '')}/reports/public/${digest}` : '';

  const findingHtml = findings.length
    ? findings
        .map((f, i) => {
          const k = String(f.severity).toUpperCase();
          const [fg, bg] = SEV_COLORS[k] || SEV_COLORS.LOW;
          return `<li class="f">
  <div class="n" style="color:${fg}">${String(i + 1).padStart(2, '0')}</div>
  <div>
    <span class="tag" style="color:${fg};background:${bg}">${esc(k)}</span>
    <h3>${esc(f.title)}</h3>
    ${f.suggestion ? `<div class="fix"><p class="lbl">Recommended fix</p><p>${esc(f.suggestion)}</p></div>` : ''}
  </div>
</li>`;
        })
        .join('\n')
    : '<p class="muted">No findings were included in this report.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(report.contractName)} - Solace security audit</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:#fafaf8;color:#1e293b;line-height:1.55}
.hero{background:#0f172a;color:#fff;padding:40px 20px 72px}.wrap{max-width:820px;margin:0 auto}
.eyebrow{color:#fdda24;font-size:11px;letter-spacing:.2em;text-transform:uppercase}
h1{font-size:34px;line-height:1.1;margin:10px 0 12px;letter-spacing:-.02em;word-break:break-word}
.sum{color:rgba(255,255,255,.72);margin:0 0 18px}
.chips span{display:inline-block;border:1px solid rgba(255,255,255,.18);border-radius:99px;padding:3px 12px;font-size:12px;margin:0 6px 6px 0;color:rgba(255,255,255,.8)}
.chips .ok{background:rgba(52,211,153,.15);border-color:transparent;color:#6ee7b7}
.score{display:flex;align-items:center;gap:18px;margin-top:26px}
.big{font-size:56px;font-weight:700;line-height:1}.big small{font-size:16px;color:rgba(255,255,255,.5);font-weight:400}
.ledger{display:grid;grid-template-columns:repeat(5,1fr);background:#fff;border:1px solid #e2e8f0;border-radius:16px;margin-top:-44px;overflow:hidden;box-shadow:0 20px 50px -25px rgba(15,23,42,.35)}
.ledger div{padding:14px 16px;border-right:1px solid #e2e8f0}.ledger div:last-child{border-right:0}
.ledger p{margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#64748b}.ledger b{font-size:26px}
h2{font-size:22px;margin:44px 0 6px;letter-spacing:-.01em}.sub{color:#64748b;margin:0 0 18px;font-size:14px}
.warn{font-size:13px;color:#92400e;background:#fffbeb;border-radius:10px;padding:10px 14px}
ol{list-style:none;padding:0;margin:0}.f{display:grid;grid-template-columns:56px 1fr;gap:12px;padding:22px 0;border-bottom:1px solid #e2e8f0}
.n{font:700 32px ui-monospace,Menlo,Consolas,monospace;line-height:1}
.tag{display:inline-block;font-size:10px;font-weight:700;letter-spacing:.08em;border-radius:99px;padding:3px 10px}
h3{margin:8px 0 0;font-size:17px;word-break:break-word}
.fix{margin-top:12px;border:1px dashed #cbd5e1;border-radius:12px;padding:12px 14px}.fix p{margin:0;white-space:pre-wrap;word-break:break-word;font-size:14px}
.lbl{font-size:11px!important;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin-bottom:6px!important}
.proof{background:#0f172a;color:#fff;border-radius:16px;padding:22px 24px;margin-top:44px}
.proof h2{margin-top:0;color:#fff}.proof p{color:rgba(255,255,255,.7);font-size:14px}
.mono{font:12px ui-monospace,Menlo,Consolas,monospace;word-break:break-all;background:rgba(255,255,255,.07);border-radius:8px;padding:8px 10px;color:#fff}
.proof a{color:#fdda24}.muted{color:#64748b}footer{font-size:12px;color:#64748b;margin:32px 0 48px}
@media(max-width:640px){h1{font-size:26px}.ledger{grid-template-columns:repeat(2,1fr)}.ledger div{border-bottom:1px solid #e2e8f0}.f{grid-template-columns:40px 1fr}.n{font-size:24px}}
</style>
</head>
<body>
<section class="hero"><div class="wrap">
  <div class="eyebrow">Solace security audit</div>
  <h1>${esc(report.contractName)}</h1>
  ${report.summary ? `<p class="sum">${esc(report.summary)}</p>` : ''}
  <div class="chips"><span class="ok">&#10003; Recorded on Stellar</span><span>${type}</span><span>${when}</span></div>
  <div class="score"><div class="big" style="color:${vColor}">${esc(report.riskScore)}<small> / 100 risk</small></div>
  <div><b style="color:${vColor}">${vLabel}</b><br><span style="color:rgba(255,255,255,.6);font-size:13px">${vNote} Lower is safer.</span></div></div>
</div></section>
<main class="wrap" style="padding:0 20px">
  <div class="ledger">
    <div><p>Findings</p><b>${findings.length}</b></div>
    ${Object.entries(counts).map(([k, n]) => `<div><p>${k[0] + k.slice(1).toLowerCase()}</p><b style="color:${n ? SEV_COLORS[k][0] : '#cbd5e1'}">${n}</b></div>`).join('')}
  </div>

  <h2>Findings &amp; suggested fixes</h2>
  <p class="sub">${findings.length} issue${findings.length === 1 ? '' : 's'}, ordered as reported.</p>
  <p class="warn">AI-generated suggestions, not audited patches. Confirm the root cause, test any change, and run a new audit before deploying.</p>
  <ol>
${findingHtml}
  </ol>

  <section class="proof">
    <h2>Is this report genuine?</h2>
    <p>This page is a readable copy. The original report data is stored on IPFS, and its SHA-256 fingerprint is permanently recorded on the Stellar blockchain. If the data were changed, the fingerprint would no longer match.</p>
    <p style="margin-bottom:6px">Fingerprint recorded on Stellar</p>
    <div class="mono">${esc(digest)}</div>
    <p style="margin-top:14px">
      <a href="/ipfs/${esc(dataCid)}">Original data file (IPFS)</a>${txUrl ? ` &nbsp;&middot;&nbsp; <a href="${txUrl}" rel="noopener">Stellar transaction</a>` : ''}${pageUrl ? ` &nbsp;&middot;&nbsp; <a href="${esc(pageUrl)}" rel="noopener">Check it on Solace</a>` : ''}
    </p>
  </section>
  <footer>Source code and attack walkthroughs are not published. Generated by Solace.</footer>
</main>
</body>
</html>
`;
}

/**
 * Pin the report to IPFS via Pinata: the exact canonical bytes (whose CID is derived
 * from the on-chain fingerprint) plus a readable HTML copy for people.
 * Never throws: publishing must not fail because IPFS is unavailable.
 * @returns {Promise<{ pinned: boolean, cid: string, gatewayUrl: string, status: string, providerCid?: string, htmlCid?: string }>}
 */
export async function pinReport({ canonicalReport, digest, name, transactionHash, skipData = false }) {
  const cid = cidFromDigest(digest);
  const base = { cid, gatewayUrl: gatewayUrl(cid) };
  if (!process.env.PINATA_JWT) return { ...base, pinned: false, status: 'skipped: IPFS pinning not configured (set PINATA_JWT)' };
  const label = name || `solace-report-${digest.slice(0, 12)}`;

  let result = { ...base, pinned: true, status: 'pinned' };
  if (!skipData) {
    try {
      const providerCid = await pinataUpload(canonicalReport, { type: 'application/json', filename: `${label}.json`, name: label });
      if (providerCid && providerCid !== cid) {
        // Pinned, but under a different CID layout (e.g. a UnixFS wrapper). Both resolve to the
        // same bytes; keep the provider's CID for the link and note the mismatch.
        result = { ...base, pinned: true, providerCid, gatewayUrl: gatewayUrl(providerCid), status: 'pinned (provider CID differs from fingerprint CID)' };
      }
    } catch (err) {
      return { ...base, pinned: false, status: `failed: ${String(err.message).slice(0, 100)}` };
    }
  }

  // Readable copy; failure here leaves the verifiable data copy in place.
  try {
    const html = renderReportHtml(JSON.parse(canonicalReport), {
      digest,
      dataCid: result.providerCid || cid,
      transactionHash,
      appUrl: process.env.APP_URL,
    });
    result.htmlCid = await pinataUpload(html, { type: 'text/html', filename: `${label}.html`, name: `${label}-readable` });
  } catch (err) {
    console.warn(`[IPFS] Readable copy not pinned: ${err.message}`);
  }
  return result;
}
