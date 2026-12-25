/** TEST-1: imported first by test/setup.ts, so each test file gets its own Redis key prefix (redisPrefixValue.ts). */
import { isolatedRedisPrefix } from "./redisPrefixValue";

process.env.REDIS_PREFIX = isolatedRedisPrefix({ REDIS_PREFIX: process.env.REDIS_PREFIX });
