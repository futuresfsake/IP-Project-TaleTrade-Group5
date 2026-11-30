/* eslint-env node */
// PM2 settings for a hosted server (see DEPLOY.md). Settings and secrets come from .env.
module.exports = {
  apps: [
    {
      name: 'taletrade-api',
      script: 'src/index.js',
      cwd: __dirname,
      // One process: admin sessions and rate limits live in memory.
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '300M',
      // Give up instead of looping forever when the settings are wrong.
      max_restarts: 10,
      min_uptime: '10s',
    },
  ],
};
