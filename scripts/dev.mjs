// Starts the API (port 5000) and the web app (port 3000) together: `npm run dev`.
import { spawn } from 'node:child_process';

for (const script of ['server:dev', 'client:dev']) {
  const child = spawn(`npm run ${script}`, { stdio: 'inherit', shell: true });
  // If one side stops, exit so the failure is not hidden behind the other.
  child.on('exit', (code) => process.exit(code ?? 1));
}
