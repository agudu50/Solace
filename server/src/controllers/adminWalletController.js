/**
 * Moving the administrator role to a new wallet (key rotation).
 *
 * A session alone is not enough: the current wallet and the new wallet must each
 * sign a one-time challenge that names the other side of the transfer. This stops
 * a stolen session from taking over the admin role, and stops a mistyped address
 * from locking the admin out.
 */
import { createChallenge, verifyAndConsumeChallenge } from '../services/challengeService.js';
import { findUserByWallet, createUser, updateUserRole, isValidStellarAddress, normalizeWallet } from '../services/userService.js';
import { revokeUserSessions } from '../services/sessionService.js';
import { logAdminAction } from '../services/auditLogService.js';

// Challenge actions (the database column holds at most 64 characters).
const releaseAction = (newAddress) => `to:${newAddress}`; // signed by the current wallet
const claimAction = (oldAddress) => `from:${oldAddress}`; // signed by the new wallet

/** Returns { current, next, nextUser } or an { error } describing why the transfer is not allowed. */
async function checkTransfer(req) {
  const current = req.user.address;
  if (!current) return { error: 'This administrator account has no wallet to move from.' };

  const next = normalizeWallet(req.body?.newAddress);
  if (!isValidStellarAddress(next)) return { error: 'Enter a valid Stellar wallet address (starts with G).' };
  if (next === current) return { error: 'The new wallet must be different from your current wallet.' };

  const nextUser = await findUserByWallet(next);
  if (nextUser?.role === 'super_admin') return { error: 'That wallet is already an administrator.' };
  if (nextUser && nextUser.status !== 'active') return { error: 'That wallet is suspended or revoked.' };

  return { current, next, nextUser };
}

/** POST /api/admin/wallet/prepare  { newAddress } */
export async function prepareAdminWalletHandler(req, res) {
  try {
    const { current, next, error } = await checkTransfer(req);
    if (error) return res.status(400).json({ success: false, error });

    const domain = req.get('host');
    const pick = ({ challengeId, message }) => ({ challengeId, message });
    res.json({
      success: true,
      current: pick(await createChallenge(current, releaseAction(next), domain)),
      next: pick(await createChallenge(next, claimAction(current), domain)),
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

/** POST /api/admin/wallet/confirm  { newAddress, current: { challengeId, signature }, next: { challengeId, signature } } */
export async function confirmAdminWalletHandler(req, res) {
  try {
    const { current, next, nextUser, error } = await checkTransfer(req);
    if (error) return res.status(400).json({ success: false, error });

    try {
      await verifyAndConsumeChallenge({
        challengeId: req.body.current?.challengeId,
        signature: req.body.current?.signature,
        address: current,
        expectedAction: releaseAction(next),
      });
      await verifyAndConsumeChallenge({
        challengeId: req.body.next?.challengeId,
        signature: req.body.next?.signature,
        address: next,
        expectedAction: claimAction(current),
      });
    } catch (err) {
      return res.status(400).json({ success: false, error: `Wallet signature check failed: ${err.message}` });
    }

    // Grant before removing, so a failure part-way never leaves the platform without an admin.
    const target = nextUser || (await createUser(next, 'user'));
    await updateUserRole(next, 'super_admin');
    await updateUserRole(current, 'user');
    await revokeUserSessions(req.user.id);
    await revokeUserSessions(target.id);

    await logAdminAction({
      actorWallet: current,
      action: 'ADMIN_WALLET_CHANGE',
      target: next,
      details: { previousWallet: current },
      ipAddress: req.ip,
    });

    res.clearCookie('solace_session', { path: '/' });
    res.json({ success: true, newAddress: next, message: 'Admin access moved. Sign in again with the new wallet.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}
