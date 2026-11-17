/**
 * OPTIONAL: the LearnSight React development server (Vite, hot reload) on port 5173.
 *
 *   pm2 start ecosystem.dev-web.config.cjs
 *
 * Not needed for the pilot (the backend serves the built React app on port 4000). Kept separate because port 5173 is frequently held by another project's Vite server;
 * `--strictPort` makes this fail loudly when 5173 is taken instead of silently moving to 5174, and nothing already on 5173 is ever stopped by this file.
 */
const path = require('path');
const WEB = path.join(__dirname, 'frontend-react');

module.exports = {
  apps: [
    {
      name: 'learnsight-web-dev',
      cwd: WEB,
      script: path.join(WEB, 'node_modules', 'vite', 'bin', 'vite.js'),
      args: '--host 127.0.0.1 --port 5173 --strictPort',
      interpreter: 'node',
      watch: false,
      autorestart: true,
      max_restarts: 5,
      min_uptime: '15s',
      time: true,
      merge_logs: true,
      out_file: path.join(__dirname, 'backend', '.runtime', 'pm2-web-dev.out.log'),
      error_file: path.join(__dirname, 'backend', '.runtime', 'pm2-web-dev.err.log'),
    },
  ],
};
