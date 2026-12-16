import assert from 'node:assert/strict';
import test from 'node:test';
import { createRedisConnectionOptions } from '../src/config/redisConnection.js';

test('parses Redis credentials, database, and TLS options', () => {
  assert.deepEqual(
    createRedisConnectionOptions('rediss://worker:p%40ss@redis.example:6380/2'),
    {
      host: 'redis.example',
      port: 6380,
      connectTimeout: 10000,
      maxRetriesPerRequest: null,
      username: 'worker',
      password: 'p@ss',
      db: 2,
      tls: {},
    },
  );
});

test('rejects missing and unsupported Redis URLs', () => {
  assert.throws(() => createRedisConnectionOptions(''), /REDIS_URL is required/);
  assert.throws(
    () => createRedisConnectionOptions('http://redis.example'),
    /must use redis:\/\/ or rediss:\/\//,
  );
});
