const { Queue } = require('bullmq');
const { redisConfig } = require('../database/redis');

module.exports = new Queue('emailQueue', {
  connection: { ...redisConfig, maxRetriesPerRequest: 1, enableOfflineQueue: false },
});
