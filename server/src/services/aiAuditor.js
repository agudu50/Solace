import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { SYSTEM_PROMPT, buildUserPrompt, parseModelJson, normalizeAttackSurface } from './auditPrompt.js';

dotenv.config();

// Initialize the Google GenAI SDK with explicit API key
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Prioritize ultra-fast, low-latency models with high availability
export const CANDIDATE_MODELS = (process.env.GEMINI_MODELS?.split(',').map((m) => m.trim()).filter(Boolean)) || [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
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

  // Iterate through available models with immediate fail-over
  for (const model of CANDIDATE_MODELS) {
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
      console.warn(`[!] Model ${model} unavailable (${error?.status || error?.message || 'Error'}). Failing over instantly to next candidate...`);
      // Do not sleep; immediately try next candidate model
      continue;
    }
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



