import { createChallenge, verifyAndConsumeChallenge } from '../services/challengeService.js';
import {
  findUserByWallet,
  findUserById,
  findUserByEmail,
  createUser,
  createEmailUser,
  loginEmailUser,
  requestPasswordReset,
  resetPasswordWithToken,
  linkWalletToUser,
  recordLogin,
  isValidStellarAddress,
  normalizeWallet,
  getTermsAcceptance,
  acceptTerms,
} from '../services/userService.js';
import { createSession, revokeSession } from '../services/sessionService.js';
import { getUserBalance } from '../services/creditStore.js';
import { publicError } from '../utils/publicError.js';

/**
 * Request an authentication challenge
 * POST /api/auth/challenge
 */
export async function getChallengeHandler(req, res) {
  try {
    const address = req.body?.address || req.query?.address;
    const action = req.body?.action || 'solace-auth-login';

    if (!address) {
      return res.status(400).json({
        success: false,
        error: 'Wallet address is required to request an authentication challenge.',
      });
    }

    const normalized = normalizeWallet(address);
    if (!isValidStellarAddress(normalized)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Stellar public key format (expected 56-character string starting with G).',
      });
    }

    // Determine domain from request headers or environment
    const rawHost = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
    const domain = process.env.APP_DOMAIN || rawHost.split(':')[0] || 'localhost';

    const challenge = await createChallenge(normalized, action, domain);

    res.json({
      success: true,
      challengeId: challenge.challengeId,
      address: challenge.address,
      nonce: challenge.nonce,
      domain: challenge.domain,
      action: challenge.action,
      message: challenge.message,
      issuedAt: challenge.issuedAt,
      expiresAt: challenge.expiresAt,
    });
  } catch (err) {
    console.error('[Auth] Error generating challenge:', err.message);
    res.status(500).json({
      success: false,
      error: publicError(err, 'Failed to generate authentication challenge.'),
    });
  }
}

/**
 * Verify cryptographic signature and establish authenticated session
 * POST /api/auth/verify
 */
export async function verifyChallengeHandler(req, res) {
  try {
    const { challengeId, address, signature, action } = req.body || {};

    if (!challengeId || !address || !signature) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: challengeId, address, and signature are all required.',
      });
    }

    const normalized = normalizeWallet(address);
    if (!isValidStellarAddress(normalized)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Stellar public key format.',
      });
    }

    // 1 + 2. Verify the signature and look up the user concurrently. Each DB
    // round-trip to Neon costs ~250ms, so running the read-only user lookup
    // alongside verification shortens sign-in noticeably. The user record is
    // only acted on after verification succeeds.
    const userLookup = findUserByWallet(normalized);
    userLookup.catch(() => {}); // verification may throw first; avoid an unhandled rejection

    const verification = await verifyAndConsumeChallenge({
      challengeId,
      address: normalized,
      signature,
      expectedAction: action || null,
    });

    let user = await userLookup;

    // If attempting administrator login:
    if (verification.action === 'solace-admin-login') {
      // Only super admins may sign in to the admin console.
      if (!user || user.role !== 'super_admin') {
        return res.status(403).json({
          success: false,
          error: `Access Denied: Wallet ${normalized} is not authorized for administrator access. Please contact a platform super administrator.`,
          code: 'UNAUTHORIZED_ADMIN_WALLET',
        });
      }
    }

    // If new user, register as ordinary user ('user' role)
    let isReturningUser = false;
    if (!user) {
      user = await createUser(normalized, 'user');
      console.log(`[Auth] Registered new wallet user: ${normalized} [role: user]`);
    } else {
      if (user.status !== 'active') {
        return res.status(403).json({
          success: false,
          error: 'Your account has been suspended by an administrator. Please contact support.',
          code: 'ACCOUNT_SUSPENDED',
        });
      }
      isReturningUser = true;
    }

    // 3. Establish secure session (in parallel with the last-login timestamp write)
    const metadata = {
      ip: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent'],
      adminVerified: verification.action === 'solace-admin-login',
    };

    const [session] = await Promise.all([
      createSession(user, metadata),
      isReturningUser ? recordLogin(normalized) : null,
    ]);

    // 4. Set secure HTTP-only cookie
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('solace_session', session.token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      // No maxAge: a browser-session cookie, cleared when the browser closes.
      // The server-side session itself still expires after 24 hours.
    });

    const userCredits = await getUserBalance(normalized);

    res.json({
      success: true,
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        address: user.wallet_address,
        role: user.role,
        status: user.status,
        createdAt: user.created_at,
        availableCredits: userCredits.availableCredits,
      },
    });
  } catch (err) {
    console.error('[Auth] Verification failed:', err.message);
    const statusCode = err.message.includes('expired') || err.message.includes('already been used') ? 401 : 400;
    res.status(statusCode).json({
      success: false,
      error: publicError(err, 'Signature verification failed.'),
    });
  }
}

/**
 * Get current authenticated user session details
 * GET /api/auth/me
 */
/**
 * Register with Email and Password
 * POST /api/auth/register
 */
export async function registerEmailHandler(req, res) {
  try {
    const { name, email, password } = req.body || {};

    const user = await createEmailUser({ name, email, password });
    const userCredits = await getUserBalance(user.wallet_address || user.id);

    const session = await createSession(user, {
      ip: req.ip || req.headers['x-forwarded-for'],
      userAgent: req.headers['user-agent'],
    });

    res.cookie('solace_session', session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      // No maxAge: a browser-session cookie, cleared when the browser closes.
      // The server-side session itself still expires after 24 hours.
    });

    res.status(201).json({
      success: true,
      token: session.token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        address: user.wallet_address || null,
        role: user.role,
        status: user.status,
        authProvider: user.auth_provider,
        createdAt: user.created_at,
        availableCredits: userCredits.availableCredits,
      },
    });
  } catch (err) {
    console.error('[Auth] Registration error:', err.message);
    res.status(400).json({
      success: false,
      error: err.message || 'Failed to register account.',
    });
  }
}

/**
 * Log in with Email and Password
 * POST /api/auth/login
 */
export async function loginEmailHandler(req, res) {
  try {
    const { email, password } = req.body || {};

    const user = await loginEmailUser(email, password);
    // Checked only after the password, so this does not reveal which emails have accounts.
    if (user.wallet_address) {
      return res.status(403).json({
        success: false,
        error: 'This account signs in with its wallet. Choose the wallet option and confirm in Freighter.',
        code: 'WALLET_SIGN_IN_REQUIRED',
      });
    }
    const userCredits = await getUserBalance(user.wallet_address || user.id);

    const session = await createSession(user, {
      ip: req.ip || req.headers['x-forwarded-for'],
      userAgent: req.headers['user-agent'],
    });

    res.cookie('solace_session', session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      // No maxAge: a browser-session cookie, cleared when the browser closes.
      // The server-side session itself still expires after 24 hours.
    });

    res.json({
      success: true,
      token: session.token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        address: user.wallet_address || null,
        role: user.role,
        status: user.status,
        authProvider: user.auth_provider,
        createdAt: user.created_at,
        lastLoginAt: user.last_login_at,
        availableCredits: userCredits.availableCredits,
      },
    });
  } catch (err) {
    console.error('[Auth] Login error:', err.message);
    res.status(401).json({
      success: false,
      error: err.message || 'Invalid email or password.',
    });
  }
}

/**
 * Request Password Reset Token
 * POST /api/auth/forgot-password
 */
export async function forgotPasswordHandler(req, res) {
  try {
    const { email } = req.body || {};
    const result = await requestPasswordReset(email);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}

/**
 * Reset Password with Token
 * POST /api/auth/reset-password
 */
export async function resetPasswordHandler(req, res) {
  try {
    const { email, code, token, newPassword } = req.body || {};
    const result = await resetPasswordWithToken(email, code || token, newPassword);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}

/**
 * Link an authenticated Stellar wallet to the current user's account
 * POST /api/auth/link-wallet
 */
export async function linkWalletHandler(req, res) {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const { walletAddress, challengeId, signature } = req.body || {};
    if (!walletAddress || !challengeId || !signature) {
      return res.status(400).json({
        success: false,
        error: 'walletAddress, challengeId, and cryptographic signature are required.',
      });
    }

    // Linking would move the admin role with only one signature; admins use
    // /api/admin/wallet, which also requires the current wallet to sign.
    if (req.user.role === 'super_admin') {
      return res.status(403).json({ success: false, error: 'Change an administrator wallet from the admin console (Security tab).' });
    }

    const normalized = normalizeWallet(walletAddress);

    // The wallet is the sign-in key and the only payer, so a session alone cannot swap it.
    if (req.user.address && req.user.address !== normalized) {
      return res.status(403).json({ success: false, error: 'This account already has a wallet.' });
    }

    // 1. Verify cryptographic signature of the wallet being linked
    await verifyAndConsumeChallenge({
      challengeId,
      address: normalized,
      signature,
      expectedAction: 'solace-link-wallet',
    });

    // 2. Link wallet to the user record
    const linkResult = await linkWalletToUser({
      userId: req.user.id,
      walletAddress: normalized,
    });

    // 3. Issue updated session
    const updatedUser = await findUserById(req.user.id);
    const session = await createSession(updatedUser);

    res.cookie('solace_session', session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      // No maxAge: a browser-session cookie, cleared when the browser closes.
      // The server-side session itself still expires after 24 hours.
    });

    res.json({
      success: true,
      walletAddress: linkResult.walletAddress,
      authProvider: linkResult.authProvider,
      token: session.token,
      message: 'Wallet linked successfully to your account.',
    });
  } catch (err) {
    console.error('[Auth] Link wallet error:', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
}

/**
 * Get current authenticated user session details
 * GET /api/auth/me
 */
export async function getMeHandler(req, res) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated.',
        code: 'NOT_AUTHENTICATED',
      });
    }

    let user = null;
    if (req.user.id) {
      user = await findUserById(req.user.id);
    }
    if (!user && req.user.address) {
      user = await findUserByWallet(req.user.address);
    }

    if (!user || user.status !== 'active') {
      return res.status(401).json({
        success: false,
        error: 'Session invalid or account suspended.',
      });
    }

    const creditKey = user.wallet_address || user.id;
    const userCredits = await getUserBalance(creditKey);

    res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name || null,
        email: user.email || null,
        address: user.wallet_address || null,
        authProvider: user.auth_provider || 'wallet',
        role: user.role,
        status: user.status,
        adminVerifiedAt: req.user.adminVerifiedAt || null,
        createdAt: user.created_at,
        lastLoginAt: user.last_login_at,
        availableCredits: userCredits.availableCredits,
        totalPurchased: userCredits.totalPurchased,
        totalConsumed: userCredits.totalConsumed,
        permissions: {
          isAdmin: user.role === 'super_admin',
          isSuperAdmin: user.role === 'super_admin',
          canAudit: user.status === 'active' && userCredits.availableCredits > 0,
        },
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Logout and invalidate session
 * POST /api/auth/logout
 */
export async function logoutHandler(req, res) {
  try {
    const token = req.cookies?.solace_session || (req.headers.authorization && req.headers.authorization.substring(7));
    if (token) {
      await revokeSession(token);
    }

    res.clearCookie('solace_session', { path: '/' });
    res.json({
      success: true,
      message: 'Logged out successfully.',
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Evaluator Signer Endpoint (Server-Side Non-Custodial Key for Testnet Super-Admin Evaluation)
 * POST /api/auth/evaluator-sign
 */
export async function evaluatorSignHandler(req, res) {
  try {
    const { challengeId, address } = req.body || {};
    // Development-only helper that signs a challenge with the server's auditor key.
    // Disabled unless ENABLE_DEV_SIGNER=true outside production: when enabled, anyone who can
    // reach the API can sign in as the auditor wallet.
    if (process.env.ENABLE_DEV_SIGNER !== 'true' || process.env.NODE_ENV === 'production') {
      return res.status(404).json({ success: false, error: 'Not found.' });
    }
    const AUDITOR_SECRET = process.env.AUDITOR_SECRET_KEY;
    if (!AUDITOR_SECRET) return res.status(503).json({ success: false, error: 'Dev signer is not configured.' });
    const { Keypair: DevKeypair } = await import('@stellar/stellar-sdk');
    const DEMO_SIGNER = DevKeypair.fromSecret(AUDITOR_SECRET).publicKey();

    if (address !== DEMO_SIGNER) {
      return res.status(403).json({
        success: false,
        error: 'Evaluator automated signing is strictly restricted to the provisioned testnet demo keypair.',
      });
    }

    if (!challengeId) {
      return res.status(400).json({ success: false, error: 'Challenge ID is required.' });
    }

    const { Keypair } = await import('@stellar/stellar-sdk');
    const { readTable, usePostgres, query } = await import('../db/db.js');

    let challenge;
    if (usePostgres) {
      const dbRes = await query('SELECT * FROM auth_challenges WHERE id = $1', [challengeId]);
      challenge = dbRes.rows[0];
    } else {
      const challenges = readTable('auth_challenges');
      challenge = challenges.find((c) => c.id === challengeId);
    }

    if (!challenge) {
      return res.status(404).json({ success: false, error: 'Challenge not found.' });
    }

    const kp = Keypair.fromSecret(AUDITOR_SECRET);
    const sigBuffer = kp.sign(Buffer.from(challenge.message, 'utf8'));
    // stellar-sdk 17 returns a Uint8Array; wrap it so 'hex' encoding works.
    const signature = Buffer.from(sigBuffer).toString('hex');

    res.json({
      success: true,
      signature,
      address,
      challengeId,
    });
  } catch (err) {
    console.error('[Auth] Error in evaluator-sign:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Direct Wallet Login / Session Establishment
 * POST /api/auth/wallet-login
 * Called after user successfully unlocks Freighter with password and approves access
 */
export async function walletLoginHandler(req, res) {
  // Disabled: this endpoint created a session for any address without a signature,
  // which let anyone sign in as any wallet (including super admins). Wallet sign-in
  // must go through /api/auth/challenge + /api/auth/verify.
  return res.status(410).json({
    success: false,
    error: 'This sign-in method has been removed. Connect your wallet and sign the challenge instead.',
    code: 'SIGNATURE_REQUIRED',
  });
  // eslint-disable-next-line no-unreachable
  try {
    const { address } = req.body || {};
    if (!address) {
      return res.status(400).json({
        success: false,
        error: 'Wallet address is required.',
      });
    }

    const normalized = normalizeWallet(address);
    if (!isValidStellarAddress(normalized)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Stellar public key format.',
      });
    }

    let user = await findUserByWallet(normalized);
    const DEMO_SIGNER = 'GBWSB2OVP5JIWGJND5C46TAIM7AQH5YJ56576CGOPG3AXAFNHO7FDYPI';
    const defaultRole = normalized === DEMO_SIGNER ? 'super_admin' : 'user';

    if (!user) {
      user = await createUser(normalized, defaultRole);
      console.log(`[Auth] Registered new wallet user: ${normalized} [role: ${defaultRole}]`);
    } else {
      if (user.status !== 'active') {
        return res.status(403).json({
          success: false,
          error: 'Your account has been suspended by an administrator.',
          code: 'ACCOUNT_SUSPENDED',
        });
      }
      await recordLogin(normalized);
    }

    const metadata = {
      ip: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent'],
    };

    const session = await createSession(user, metadata);

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('solace_session', session.token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      // No maxAge: a browser-session cookie, cleared when the browser closes.
      // The server-side session itself still expires after 24 hours.
    });

    const userCredits = await getUserBalance(normalized);

    res.json({
      success: true,
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        address: user.wallet_address,
        role: user.role,
        status: user.status,
        authProvider: user.auth_provider || 'wallet',
        createdAt: user.created_at,
        availableCredits: userCredits.availableCredits,
      },
    });
  } catch (err) {
    console.error('[Auth] Error in wallet-login:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
}



/**
 * Terms & Conditions. Bump TERMS_VERSION whenever the terms change in a way users
 * must re-accept; it must match TERMS_VERSION in client/lib/terms.ts.
 */
export const TERMS_VERSION = '2026-11-30';

/** GET /api/auth/terms -> { currentVersion, accepted: { version, acceptedAt } | null, upToDate } */
export async function getTermsHandler(req, res) {
  try {
    const accepted = await getTermsAcceptance(req.user.id);
    res.json({ success: true, currentVersion: TERMS_VERSION, accepted, upToDate: accepted?.version === TERMS_VERSION });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

/** POST /api/auth/terms/accept  { version } */
export async function acceptTermsHandler(req, res) {
  try {
    const { version } = req.body || {};
    if (version !== TERMS_VERSION) {
      return res.status(409).json({ success: false, error: 'The terms have been updated. Please review the latest version.', currentVersion: TERMS_VERSION });
    }
    const accepted = await acceptTerms(req.user.id, TERMS_VERSION);
    res.json({ success: true, currentVersion: TERMS_VERSION, accepted, upToDate: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}
