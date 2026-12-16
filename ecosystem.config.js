const path = require("path");
const ROOT = path.resolve(__dirname);
const dotenv = require('dotenv');
dotenv.config({ path: './.env' });

// Run a single API instance in development; scale to all CPUs in production.
const API_INSTANCES = process.env.NODE_ENV === 'production' ? 'max' : 1;

module.exports = {
  apps: [
    // =====================================================
    // 1. MAIN API SERVERS (Cluster Mode)
    // =====================================================
    {
      name: "psych-api",
      script: "app.js",
      instances: API_INSTANCES,       // 1 in development, "max" (all CPUs) in production
      exec_mode: "cluster",
      watch: false,
      max_memory_restart: "1G",

      env: {
        NODE_ENV: "development",
        PORT: process.env.PORT || 4010
      },

      env_production: {
        NODE_ENV: "production",
        PORT: process.env.PORT || 4010
      },

      error_file: "./logs/err.log",
      out_file: "./logs/out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      restart_delay: 3000
    },

    // =====================================================
    // 2. BACKGROUND WORKERS (Cluster Mode)
    // =====================================================
    {
      name: "psych-worker",
      script: "./worker.js",
      instances: 1,               // each CPU gets a worker
      exec_mode: "fork",
      watch: false,

      env: {
        NODE_ENV: "development",
        PORT: process.env.WORKER_PORT || 3050   // worker port optional
      },

      env_production: {
        NODE_ENV: "production",
        PORT: process.env.WORKER_PORT || 3050
      },

      error_file: "./logs/worker-err.log",
      out_file: "./logs/worker-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      restart_delay: 2000
    }
  ]
};
