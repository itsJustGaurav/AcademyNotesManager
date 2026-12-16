export function createRedisConnectionOptions(redisUrl = process.env.REDIS_URL) {
  if (!redisUrl) {
    throw new Error('REDIS_URL is required for video queue processing');
  }

  const parsedUrl = new URL(redisUrl);
  if (!['redis:', 'rediss:'].includes(parsedUrl.protocol)) {
    throw new Error('REDIS_URL must use redis:// or rediss://');
  }

  const database = parsedUrl.pathname.slice(1);
  if (database && !/^\d+$/.test(database)) {
    throw new Error('REDIS_URL database path must be a non-negative integer');
  }

  const options = {
    host: parsedUrl.hostname,
    port: Number(parsedUrl.port) || 6379,
    connectTimeout: 10000,
    maxRetriesPerRequest: null,
  };
  if (parsedUrl.username) options.username = decodeURIComponent(parsedUrl.username);
  if (parsedUrl.password) options.password = decodeURIComponent(parsedUrl.password);
  if (database) options.db = Number(database);
  if (parsedUrl.protocol === 'rediss:') options.tls = {};
  return options;
}
