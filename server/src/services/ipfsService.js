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

/**
 * Pin the exact canonical report bytes to IPFS via Pinata.
 * Never throws: publishing must not fail because IPFS is unavailable.
 * @returns {Promise<{ pinned: boolean, cid: string, gatewayUrl: string, status: string, providerCid?: string }>}
 */
export async function pinReport({ canonicalReport, digest, name }) {
  const cid = cidFromDigest(digest);
  const base = { cid, gatewayUrl: gatewayUrl(cid) };
  if (!process.env.PINATA_JWT) return { ...base, pinned: false, status: 'skipped: IPFS pinning not configured (set PINATA_JWT)' };

  try {
    const form = new FormData();
    form.append('file', new Blob([canonicalReport], { type: 'application/json' }), `${name || digest}.json`);
    form.append('network', 'public');
    form.append('name', name || `solace-report-${digest.slice(0, 12)}`);

    const res = await fetch('https://uploads.pinata.cloud/v3/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.PINATA_JWT.trim()}` },
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ...base, pinned: false, status: `failed: Pinata ${res.status} ${String(body?.error?.message || body?.error || body?.message || '').slice(0, 80)}` };
    }
    // Response shape differs between Pinata API versions; read the CID defensively.
    const providerCid = body?.data?.cid || body?.cid || body?.IpfsHash || '';
    if (providerCid && providerCid !== cid) {
      // Pinned, but under a different CID layout (e.g. a UnixFS wrapper). Both resolve to the
      // same bytes; keep the provider's CID for the link and note the mismatch.
      return { ...base, pinned: true, providerCid, gatewayUrl: gatewayUrl(providerCid), status: 'pinned (provider CID differs from fingerprint CID)' };
    }
    return { ...base, pinned: true, status: 'pinned' };
  } catch (err) {
    return { ...base, pinned: false, status: `failed: ${String(err.message).slice(0, 100)}` };
  }
}
