import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { SYSTEM_PROMPT, buildUserPrompt, parseModelJson, normalizeAttackSurface } from './auditPrompt.js';

dotenv.config();

// Initialize the Google GenAI SDK with explicit API key
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Prioritize ultra-fast, low-latency models with high availability
export const CANDIDATE_MODELS = (process.env.GEMINI_MODELS?.split(',').map((m) => m.trim()).filter(Boolean)) || [
  // Benchmarked on a Soroban contract with planted bugs: Hydrogen found every bug in
  // every run; Flash-Lite is the fast fallback when Hydrogen is busy or rate-limited.
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];

// In-memory cache to make repeated audits instantaneous (0ms)
const auditCache = new Map();

export async function analyzeContractWithGemini(codeSnippet, isPostDeployment = false) {
  // Check cache first for exact matches
  const cacheKey = crypto
    .createHash('sha256')
    .update(`v2:${isPostDeployment}:${codeSnippet.trim()}`)
    .digest('hex');

  if (auditCache.has(cacheKey)) {
    console.log(`[*] [AI Cache Hit] Returning instant cached report for hash: ${cacheKey.slice(0, 16)}...`);
    return auditCache.get(cacheKey);
  }

  let lastError;

  // Pass 1 tries every model with immediate fail-over. Pass 2 retries only the models that
  // were busy (429/5xx/timeout) after a short pause, since capacity usually frees up within
  // seconds. This keeps Gemini from giving up while OpenRouter (which already retries) succeeds.
  const maxPasses = Number(process.env.GEMINI_MAX_PASSES) || 2;
  let queue = CANDIDATE_MODELS;
  for (let pass = 1; pass <= maxPasses && queue.length; pass++) {
  if (pass > 1) {
    console.warn(`[!] Gemini: retrying busy models (${queue.join(', ')}) in 6s...`);
    await new Promise((r) => setTimeout(r, 6000));
  }
  const busy = [];
  for (const model of queue) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          { 
            role: 'user', 
            parts: [{ text: `${SYSTEM_PROMPT}\n\n${buildUserPrompt(codeSnippet, isPostDeployment)}` }]
          }
        ],
        config: {
          responseMimeType: 'application/json',
          // Cap each attempt: a busy model can hold the request for minutes before
          // answering 503. Timing out moves on to the next (faster) candidate sooner.
          abortSignal: AbortSignal.timeout(Number(process.env.GEMINI_TIMEOUT_MS) || 120000),
        }
      });

      if (response.text) {
        const parsed = parseModelJson(response.text);
        const result = {
          ...parsed,
          attackSurface: normalizeAttackSurface(parsed.attackSurface),
          modelUsed: model,
        };

        // Store in cache (limit to 100 entries)
        if (auditCache.size > 100) {
          const firstKey = auditCache.keys().next().value;
          auditCache.delete(firstKey);
        }
        auditCache.set(cacheKey, result);

        return result;
      }
    } catch (error) {
      lastError = error;
      const transient = [429, 500, 502, 503, 504].includes(Number(error?.status)) || /timeout|abort|fetch failed|overloaded|unavailable/i.test(error?.message || '');
      if (transient) busy.push(model);
      console.warn(`[!] Model ${model} unavailable (${error?.status || error?.message || 'Error'}). Failing over instantly to next candidate...`);
      continue;
    }
  }
  queue = busy;
  }

  console.error('All Gemini AI Audit Candidates Failed:', lastError);
  throw new Error(`Failed to complete AI security analysis: ${lastError?.message || 'AI service unavailable'}`);
}

/**
 * High-level Multi-Model Audit Entry Point
 * Executes multi-model consensus across Google Gemini, OpenAI GPT-4o, and Anthropic Claude
 */
export async function analyzeContractWithAI(codeSnippet, isPostDeployment = false) {
  const { analyzeContractWithMultiModel } = await import('./multiModelAuditor.js');
  return analyzeContractWithMultiModel(codeSnippet, isPostDeployment);
}



