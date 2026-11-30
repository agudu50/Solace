/**
 * Solace Terms & Conditions.
 *
 * TERMS_VERSION must match TERMS_VERSION in server/src/controllers/authController.js.
 * Bump both (e.g. to today's date) whenever a change needs every user to re-accept.
 */
export const TERMS_VERSION = '2026-11-30';
export const TERMS_EFFECTIVE = '30 November 2026';

export interface TermsSection {
  id: string;
  title: string;
  /** Plain-language one-liner shown in the acceptance dialog. */
  summary: string;
  body: string[];
}

export const TERMS_SECTIONS: TermsSection[] = [
  {
    id: 'service',
    title: '1. What Solace is',
    summary: 'An AI-assisted security review tool for Stellar Soroban smart contracts.',
    body: [
      'Solace ("the Service") analyses Rust / Soroban smart contract source code you submit and produces a security report: a risk score, a list of findings, remediation guidance and a function-by-function attack-surface walkthrough.',
      'Analysis is performed by several independent AI models (currently Google Gemini, and models from OpenAI and Anthropic and others accessed directly or through OpenRouter) plus Solace\'s own static checks. Results are combined into a consensus report.',
      'The Service currently operates on the Stellar Testnet (Protocol 22). Features, models and pricing may change.',
    ],
  },
  {
    id: 'not-a-guarantee',
    title: '2. AI results are advisory, not a guarantee',
    summary: 'A clean report does not prove your contract is safe. Always do your own review before deploying.',
    body: [
      'AI models can miss real vulnerabilities (false negatives) and can report issues that do not exist (false positives). Multi-model consensus reduces, but does not remove, this risk.',
      'A Solace report is not a professional manual audit, a certification, or a guarantee of security, correctness or fitness for any purpose. You remain solely responsible for reviewing, testing and deciding whether to deploy your code.',
      'Do not rely on Solace as the only safeguard for contracts that hold or control funds. For production systems, combine it with tests, independent human review and, where appropriate, a professional audit.',
    ],
  },
  {
    id: 'your-code',
    title: '3. Your code and third-party AI providers',
    summary: 'Code you submit is sent to third-party AI providers. Never paste secrets or private keys.',
    body: [
      'To analyse a contract, the source code you submit is transmitted to the AI providers listed above and processed under their own terms and data policies. Do not submit code you are not allowed to share with those providers.',
      'Never include private keys, seed phrases, API keys, passwords or other secrets in submitted code. Solace is not responsible for secrets you include.',
      'You keep all rights to your code. You grant Solace permission to store the code, its SHA-256 hash and the resulting report so you can view your audit history, re-open reports and avoid paying twice for the same contract.',
    ],
  },
  {
    id: 'acceptable-use',
    title: '4. Acceptable use',
    summary: 'Use Solace to secure contracts, never to attack them.',
    body: [
      'You may audit contracts you own, contracts you are authorised to review, and publicly deployed contracts for defensive or research purposes.',
      'You must not use Solace or its findings to exploit, attack, drain or disrupt any contract, protocol or user; to develop malware; or to break any law.',
      'You must not abuse the Service: no automated scraping, attempts to bypass credits or rate limits, submitting payloads meant to attack the AI models or the platform, or interfering with other users.',
      'We may suspend or revoke access for violations, as described in section 9.',
    ],
  },
  {
    id: 'accounts',
    title: '5. Wallet accounts and sessions',
    summary: 'You sign in with your Stellar wallet. Keep your keys safe; we never see them.',
    body: [
      'You sign in by connecting a Stellar wallet (for example Freighter) and signing a one-time cryptographic challenge. Solace never receives your private key.',
      'Sessions expire after 24 hours and when you close your browser. You are responsible for every action taken with your wallet, and for keeping your wallet and device secure.',
      'Administrator roles are granted only by the platform operator from the server environment; they cannot be requested or purchased in the app.',
    ],
  },
  {
    id: 'credits',
    title: '6. Audit credits and payments',
    summary: 'Prepaid credits in XLM. One credit = one audit. Credits never expire and are generally non-refundable.',
    body: [
      'Audits are paid for with prepaid credits bought in bundles (Starter: 3 credits for 30 XLM, Growth: 6 for 60 XLM, Professional: 9 for 90 XLM, or as shown at checkout). One credit pays for one contract audit.',
      'Payments are Stellar transactions you approve in your own wallet. Blockchain transactions are final and cannot be reversed by Solace. Check the amount and network before approving.',
      'Credits are added to your balance once the payment is confirmed on the network. Credits never expire and do not renew automatically; there is no subscription.',
      'Re-auditing a contract with the same code hash does not use another credit.',
      'Publishing a report to Stellar is optional and separate from credits. Its network fee (mostly storage rent for the on-chain record, currently about 1.3 XLM on Testnet) is paid directly from your wallet to the Stellar network and shown before you sign. Solace adds no charge. A published fingerprint cannot be removed from the ledger.',
      'Credits are non-refundable and cannot be transferred, except where a payment was taken but credits were not delivered (see section 7) or where required by law.',
      'Administrators may add or remove credits (for example to correct an error or grant support credit). Every adjustment is recorded with a reason and shown in your credit history.',
    ],
  },
  {
    id: 'failed-payments',
    title: '7. Failed payments and reporting problems',
    summary: 'If a purchase fails or credits are missing, report it from your credit history and we will investigate.',
    body: [
      'Failed and cancelled purchase attempts are recorded in your credit history with their time, stage and error so you can see exactly what happened.',
      'If XLM left your wallet but credits did not arrive, report the transaction from your credit history (or with "Report a problem") within 30 days, including the transaction hash. We will verify it on the Stellar ledger and credit your account or explain the outcome.',
      'You can also report any part of the site that is not working, or an audit result you believe is wrong. Reports are sent to the platform administrators.',
    ],
  },
  {
    id: 'data',
    title: '8. Data we keep',
    summary: 'Your wallet address, audits, credit history, session details and any reports you send.',
    body: [
      'We store: your wallet address (and name/email if you add them), your role and account status, submitted code with its hash and reports, your credit ledger (purchases, adjustments, failed attempts, audits), session records (IP address and browser user agent), issue reports, and an audit log of administrator actions.',
      'Transaction details you make on Stellar are public on the ledger by nature of the blockchain.',
      'We use this data to run the Service, prevent abuse, support you and keep administrator actions accountable. We do not sell it.',
      'Cookies and browser storage are described in the Cookie Policy at /cookies. Essential ones are always on; preferences and anonymous analytics are used only if you allow them, and you can change that at any time from Cookie settings in the footer.',
    ],
  },
  {
    id: 'suspension',
    title: '9. Suspension and termination',
    summary: 'Accounts that break these terms can be suspended.',
    body: [
      'Administrators may suspend or revoke an account that violates these terms or puts the Service or other users at risk. Suspended accounts cannot sign in or run audits.',
      'You can stop using Solace at any time. Unused credits remain on your account if you return.',
    ],
  },
  {
    id: 'liability',
    title: '10. Availability and liability',
    summary: 'The Service is provided "as is". We are not liable for losses from deploying or relying on audited code.',
    body: [
      'The Service is provided "as is" and "as available". AI providers, the Stellar network and other dependencies can be slow or unavailable, and features can change.',
      'To the maximum extent permitted by law, Solace and its operators are not liable for any loss of funds, data, profits or other damages arising from your use of the Service, from reliance on any report, or from deploying or operating any contract, whether or not it was audited with Solace.',
    ],
  },
  {
    id: 'changes',
    title: '11. Changes to these terms',
    summary: 'If the terms change, you will be asked to accept the new version before continuing.',
    body: [
      'We may update these terms. When we do, the version date above changes and you will be asked to review and accept the new terms the next time you use Solace. If you do not accept them, you can disconnect and stop using the Service.',
    ],
  },
];
