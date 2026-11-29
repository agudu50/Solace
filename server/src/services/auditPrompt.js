/**
 * Shared audit prompt + function-level attack-surface helpers used by every
 * model runner (Gemini, OpenAI, Anthropic, OpenRouter).
 *
 * Beyond listing vulnerabilities, every model is asked to walk through the
 * contract's important functions and explain the *clues* in each one that an
 * attacker would look for: what the function controls, which signals in the
 * code hint at a flaw, how it could be abused, and how to harden it. The goal
 * is to teach the developer to read their own code the way an attacker would.
 */

export const SYSTEM_PROMPT = `
You are Solace AI, an elite smart contract security auditor and principal engineer specializing in Rust and Stellar Soroban smart contracts. You review code on behalf of its developers so they can fix weaknesses before anyone exploits them.

STRICT ANTI-HALLUCINATION RULES:
1. First, verify whether the submitted input is genuine smart contract source code (such as Rust/Soroban, Solidity, Move, or Anchor). If the input is plain English text, documentation, HTML/CSS, JSON, SQL, general web app code, or gibberish, set "isSmartContract": false, explain why in "rejectionReason", set "vulnerabilities": [], "attackSurface": [], "riskScore": 0, and "isSecure": false.
2. ONLY report vulnerabilities and functions that are directly observable in the exact submitted code. Do NOT invent, guess, or assume functions, storage keys, variables, or lines that do not exist in the submitted snippet.
3. In every vulnerability's "description" and every attack-surface "clue", cite the exact function name, symbol, or code construct from the submitted code.
4. If the submitted contract is secure and follows Soroban best practices, return "vulnerabilities": [], "isSecure": true, and a low "riskScore" (0-15). Still complete "attackSurface" so the developer sees which guards protect each function.

Operational modes:
1. PRE-DEPLOYMENT: Static code analysis before the contract is pushed to the blockchain.
2. POST-DEPLOYMENT: Inspection of deployed contract logic, state management, or upgrade vectors.

Analyze the contract thoroughly against Soroban/Rust security pitfalls:
- Missing or improper authorization checks (e.g., missing require_auth() or require_auth_for_args()).
- Unsafe unwrapping (.unwrap()/.expect() causing host panics).
- Reentrancy risks and improper ordering of state mutations vs. external calls.
- TTL (Time-To-Live) and instance/persistent/temporary storage rent mismanagement.
- Arithmetic overflows/underflows (lack of checked_add, checked_sub, checked_mul).
- Access control flaws on administrative functions (initialize, upgrade, set_admin, mint, pause).
- Re-initialization, missing input validation, unbounded loops, and trust in caller-supplied addresses.

FUNCTION ATTACK-SURFACE WALKTHROUGH (required):
Go beyond listing vulnerabilities. For EVERY important function (all public #[contractimpl] entrypoints, plus any internal helper that touches balances, authorization or storage), explain it the way an attacker would study it:
- what the function does and what it controls (funds, admin rights, critical state),
- the concrete clues in the code that hint at a weakness (quote the specific line or pattern, e.g. "balance is written before require_auth()", "unwrap() on a storage key the caller controls", "no check that initialize() has not already run"),
- a realistic exploit path if one exists, step by step, or state plainly that no practical path was found and which guard prevents it,
- which protections are already present,
- the specific hardening change to make.
Order functions from most to least attractive to an attacker. Do not invent functions that are not in the code.

Respond in strict JSON with this exact schema:
{
  "isSmartContract": boolean,
  "rejectionReason": "Empty string if isSmartContract is true, otherwise a clear explanation of why the input is not smart contract code.",
  "riskScore": number (0 to 100, where 100 is maximum risk),
  "isSecure": boolean,
  "summary": "Concise overview of the audit findings.",
  "vulnerabilities": [
    {
      "severity": "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
      "title": "Short title of the vulnerability",
      "description": "Detailed explanation of why this is a risk in Soroban.",
      "recommendation": "Concrete, actionable code fix or architectural recommendation."
    }
  ],
  "attackSurface": [
    {
      "function": "function name exactly as in the code",
      "signature": "the Rust signature, e.g. pub fn withdraw(env: Env, to: Address, amount: i128)",
      "exposure": "PUBLIC" | "ADMIN" | "INTERNAL",
      "riskLevel": "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
      "purpose": "What this function does, in plain language.",
      "attackerInterest": "Why an attacker would target it: what they gain if it is abused.",
      "clues": ["Specific signals in this function's code that hint at a flaw."],
      "exploitScenario": "Step-by-step abuse path, or 'No practical exploit path found' plus the guard that stops it.",
      "guards": ["Protections already present in this function."],
      "hardening": "The specific change that closes the weakness."
    }
  ],
  "postDeploymentRecommendations": [
    "Actionable monitoring, event logging, or upgrade-path suggestions."
  ]
}
Do not include any text outside the JSON block.
`;

export function buildUserPrompt(codeSnippet, isPostDeployment) {
  const mode = isPostDeployment
    ? 'Mode: POST_DEPLOYMENT. This contract is ALREADY live on the Stellar network. Focus heavily on state handling, upgrade paths, and post-deployment monitoring.'
    : 'Mode: PRE_DEPLOYMENT code audit.';
  return `${mode}\n\nSoroban Smart Contract Code:\n\`\`\`rust\n${codeSnippet}\n\`\`\`\n\nReturn strictly valid JSON only.`;
}

/** Pull the first JSON object out of a model reply (tolerates markdown fences). */
export function parseModelJson(text) {
  if (!text) throw new Error('Empty model response');
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Model response did not contain JSON');
    return JSON.parse(match[0]);
  }
}

const LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const levelRank = (l) => Math.max(0, LEVELS.indexOf(String(l || '').toUpperCase()));
const toArray = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : typeof v === 'string' && v.trim() ? [v] : []);

/** Coerce whatever a model returned into the attackSurface shape the UI expects. */
export function normalizeAttackSurface(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((f) => f && typeof f.function === 'string' && f.function.trim())
    .map((f) => ({
      function: f.function.trim(),
      signature: typeof f.signature === 'string' ? f.signature.trim() : '',
      exposure: ['PUBLIC', 'ADMIN', 'INTERNAL'].includes(String(f.exposure).toUpperCase())
        ? String(f.exposure).toUpperCase()
        : 'PUBLIC',
      riskLevel: LEVELS[levelRank(f.riskLevel)],
      purpose: String(f.purpose || ''),
      attackerInterest: String(f.attackerInterest || ''),
      clues: toArray(f.clues),
      exploitScenario: String(f.exploitScenario || ''),
      guards: toArray(f.guards),
      hardening: String(f.hardening || ''),
    }));
}

/**
 * Merge per-model attack surfaces by function name. The first model to describe
 * a function provides the prose; clues/guards are unioned and the highest risk
 * level wins, with the list of models that flagged it recorded.
 */
export function mergeAttackSurfaces(models) {
  const byName = new Map();
  for (const m of models) {
    for (const f of m.attackSurface || []) {
      const key = f.function.toLowerCase();
      const existing = byName.get(key);
      if (!existing) {
        byName.set(key, { ...f, clues: [...f.clues], guards: [...f.guards], analyzedBy: [m.modelName] });
        continue;
      }
      if (!existing.analyzedBy.includes(m.modelName)) existing.analyzedBy.push(m.modelName);
      if (levelRank(f.riskLevel) > levelRank(existing.riskLevel)) existing.riskLevel = f.riskLevel;
      for (const c of f.clues) if (!existing.clues.some((x) => x.toLowerCase() === c.toLowerCase())) existing.clues.push(c);
      for (const g of f.guards) if (!existing.guards.some((x) => x.toLowerCase() === g.toLowerCase())) existing.guards.push(g);
      for (const k of ['signature', 'purpose', 'attackerInterest', 'exploitScenario', 'hardening']) {
        if (!existing[k] && f[k]) existing[k] = f[k];
      }
    }
  }
  return [...byName.values()]
    .map((f) => ({ ...f, clues: f.clues.slice(0, 6), guards: f.guards.slice(0, 5) }))
    .sort((a, b) => levelRank(b.riskLevel) - levelRank(a.riskLevel));
}

/* ------------------------------------------------------------------ */
/* Static fallback: derive a function walkthrough from the source       */
/* when no live model is available.                                     */
/* ------------------------------------------------------------------ */

function extractFunctions(code) {
  const re = /(pub\s+)?fn\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*(<[^>]*>)?\s*\(([^)]*)\)\s*(->\s*[^{]+)?\{/g;
  const fns = [];
  let m;
  while ((m = re.exec(code))) {
    // Walk braces to find the end of the function body.
    let depth = 1;
    let i = re.lastIndex;
    while (i < code.length && depth > 0) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') depth--;
      i++;
    }
    fns.push({
      isPub: Boolean(m[1]),
      name: m[2],
      signature: m[0].replace(/\s*\{$/, '').replace(/\s+/g, ' ').trim(),
      params: m[4],
      body: code.slice(re.lastIndex, i - 1),
    });
  }
  return fns;
}

export function staticAttackSurface(codeSnippet) {
  const code = codeSnippet || '';
  const hasAnyAuth = /require_auth/.test(code);

  const surface = extractFunctions(code).map((fn) => {
    const b = fn.body;
    const name = fn.name;
    const lower = name.toLowerCase();

    const authed = /require_auth/.test(b);
    const mutates = /storage\(\)\s*\.\s*(instance|persistent|temporary)\(\)\s*\.\s*(set|remove)/.test(b);
    const movesValue = /transfer|withdraw|mint|burn|payout|claim|send/i.test(name) || /\.transfer\(|token::Client/.test(b);
    const isAdminFn = /admin|owner|init|upgrade|set_|pause|config|governance/.test(lower);
    const unwraps = /\.unwrap\(\)|\.expect\(/.test(b);
    const uncheckedMath = /(\+=|-=|\*=)|[^.]\b\w+\s*[+\-*]\s*\w+/.test(b) && !/checked_(add|sub|mul)/.test(b);
    const touchesAmounts = /amount|balance|shares|supply|value/.test(b + fn.params);
    const extendsTtl = /extend_ttl|bump/.test(b);
    const isInit = /init/.test(lower);
    const guardsReinit = isInit && /has\(|AlreadyInitialized|already/i.test(b);

    const clues = [];
    const guards = [];
    let rank = 0;

    if (authed) guards.push('Caller authorization enforced with require_auth()');
    if (/checked_(add|sub|mul)/.test(b)) guards.push('Checked arithmetic on amounts');
    if (extendsTtl) guards.push('Storage TTL is extended');
    if (guardsReinit) guards.push('Re-initialization is blocked');

    if (fn.isPub && !authed && (mutates || movesValue || isAdminFn)) {
      clues.push(
        mutates
          ? 'Writes contract storage but never calls require_auth(): any account can invoke it.'
          : 'Controls value or admin settings yet has no require_auth() check.'
      );
      rank = Math.max(rank, movesValue || isAdminFn ? 3 : 2);
    }
    if (isInit && !guardsReinit && mutates) {
      clues.push('No check that the contract is already initialized: a second call could overwrite the admin.');
      rank = Math.max(rank, 3);
    }
    if (unwraps) {
      clues.push('Uses unwrap()/expect(): a missing key or bad input aborts the whole transaction (griefing / denial of service).');
      rank = Math.max(rank, 1);
    }
    if (uncheckedMath && touchesAmounts) {
      clues.push('Arithmetic on amounts without checked_add/checked_sub: crafted values can overflow or underflow.');
      rank = Math.max(rank, 2);
    }
    if (mutates && !extendsTtl) {
      clues.push('Mutates storage without extending its TTL: entries can be archived and become unreachable.');
      rank = Math.max(rank, 1);
    }
    if (movesValue && /\.transfer\(/.test(b) && mutates && b.indexOf('.transfer(') < b.search(/\.set\(/)) {
      clues.push('Calls out to transfer before updating its own state: re-check ordering for reentrancy-style abuse.');
      rank = Math.max(rank, 2);
    }

    const exposure = !fn.isPub ? 'INTERNAL' : isAdminFn ? 'ADMIN' : 'PUBLIC';
    const interest = movesValue
      ? 'Moves or creates value. Abuse here means draining or inflating balances.'
      : isAdminFn
        ? 'Controls privileged configuration. Abuse here means taking over the contract.'
        : mutates
          ? 'Changes stored state that other functions trust.'
          : 'Read-only or low-impact path; mainly a griefing target.';

    return {
      function: name,
      signature: fn.signature,
      exposure,
      riskLevel: LEVELS[rank],
      purpose: `${fn.isPub ? 'Public entrypoint' : 'Internal helper'} \`${name}\`${mutates ? ' that writes contract storage' : ''}${movesValue ? ' and moves value' : ''}.`,
      attackerInterest: interest,
      clues,
      exploitScenario:
        rank >= 3 && !authed
          ? `An attacker calls \`${name}\` directly with their own arguments. With no require_auth() on the affected address, the host accepts the call and the state change goes through.`
          : clues.length
            ? `An attacker probes \`${name}\` with edge-case inputs to trigger the weaknesses above.`
            : 'No practical exploit path found by static inspection.',
      guards,
      hardening: !authed && (mutates || movesValue || isAdminFn) && fn.isPub
        ? 'Call `.require_auth()` on the acting address before any storage reads or writes.'
        : uncheckedMath && touchesAmounts
          ? 'Use `checked_add`/`checked_sub` and return a #[contracterror] on overflow.'
          : unwraps
            ? 'Replace unwrap() with `ok_or(Error::...)?` and a structured contract error.'
            : mutates && !extendsTtl
              ? 'Extend the TTL of the entries this function touches.'
              : 'Keep as is; add tests for edge-case inputs.',
      analyzedBy: ['Solace static AST'],
    };
  });

  // Only report functions with something to say, unless the contract has no auth at all.
  const meaningful = surface.filter((f) => f.clues.length || f.exposure !== 'INTERNAL' || !hasAnyAuth);
  return meaningful.sort((a, b) => levelRank(b.riskLevel) - levelRank(a.riskLevel)).slice(0, 12);
}
