import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  withRetry,
  withTimeout,
  ReviewError,
  ErrorCodes,
  formatError,
} from '../src/utils/error-handler.js';
import { RateLimiter, withRateLimit } from '../src/utils/rate-limiter.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('withRetry', () => {
  it('returns the result on the first success', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    await expect(withRetry(fn, 3, 1)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries until it succeeds', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue('ok');
    await expect(withRetry(fn, 3, 1)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws RETRY_EXHAUSTED after all attempts fail', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('always fails'));
    const error = await withRetry(fn, 2, 1).catch((e) => e);
    expect(error).toBeInstanceOf(ReviewError);
    expect(error.code).toBe(ErrorCodes.RETRY_EXHAUSTED);
    expect(error.message).toContain('always fails');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('uses exponential backoff with jitter', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 50ms jitter
    const fn = vi.fn().mockRejectedValue(new Error('x'));
    const done = withRetry(fn, 3, 1000).catch(() => undefined);

    await vi.advanceTimersByTimeAsync(0);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1049); // 1000 * 2^0 + 50
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2049); // 1000 * 2^1 + 50
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fn).toHaveBeenCalledTimes(3);
    await done;
  });
});

describe('withTimeout', () => {
  it('returns the result when the function finishes in time', async () => {
    await expect(withTimeout(async () => 42, 1000)).resolves.toBe(42);
  });

  it('rejects with AGENT_TIMEOUT when the function is too slow', async () => {
    const slow = () => new Promise((resolve) => setTimeout(resolve, 200));
    const error = await withTimeout(slow, 10, 'too slow').catch((e) => e);
    expect(error).toBeInstanceOf(ReviewError);
    expect(error.code).toBe(ErrorCodes.AGENT_TIMEOUT);
    expect(error.message).toBe('too slow');
  });

  it('clears its timer once the function settles', async () => {
    vi.useFakeTimers();
    await withTimeout(async () => 'fast', 60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('propagates errors thrown by the function', async () => {
    await expect(
      withTimeout(async () => {
        throw new Error('inner');
      }, 1000),
    ).rejects.toThrow('inner');
  });
});

describe('formatError', () => {
  it('formats ReviewError, Error and unknown values', () => {
    expect(formatError(new ReviewError('bad', ErrorCodes.PR_NOT_FOUND))).toBe(
      '[PR_NOT_FOUND] bad',
    );
    expect(formatError(new Error('plain'))).toBe('plain');
    expect(formatError('text')).toBe('text');
  });
});

describe('RateLimiter', () => {
  it('allows requests within limits', () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 2,
      maxTokensPerMinute: 1000,
      maxConcurrent: 2,
    });
    expect(limiter.canProceed(500)).toBe(true);
  });

  it('blocks when the token budget would be exceeded', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 10,
      maxTokensPerMinute: 1000,
      maxConcurrent: 10,
    });
    await limiter.acquire(800);
    limiter.release();
    expect(limiter.canProceed(300)).toBe(false);
    expect(limiter.canProceed(200)).toBe(true);
  });

  it('blocks when the request count per minute is reached', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 2,
      maxTokensPerMinute: 100000,
      maxConcurrent: 10,
    });
    await limiter.acquire(1);
    await limiter.acquire(1);
    limiter.release();
    limiter.release();
    expect(limiter.canProceed(1)).toBe(false);
    expect(limiter.getStatus().availableRequests).toBe(0);
  });

  it('drops requests older than 60 seconds from the sliding window', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 1,
      maxTokensPerMinute: 100000,
      maxConcurrent: 10,
    });
    await limiter.acquire(1);
    limiter.release();
    expect(limiter.canProceed(1)).toBe(false);
    vi.advanceTimersByTime(60_001);
    expect(limiter.canProceed(1)).toBe(true);
    expect(limiter.getStatus().requestsInWindow).toBe(0);
  });

  it('limits concurrency and wakes waiters on release', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 100,
      maxTokensPerMinute: 1_000_000,
      maxConcurrent: 1,
    });
    await limiter.acquire(1);

    let secondAcquired = false;
    const second = limiter.acquire(1).then(() => {
      secondAcquired = true;
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(secondAcquired).toBe(false);
    expect(limiter.getStatus().activeRequests).toBe(1);

    limiter.release();
    await second;
    expect(secondAcquired).toBe(true);
    expect(limiter.getStatus().activeRequests).toBe(1);
    limiter.release();
  });

  it('waits for the window to free up when the rate limit is hit', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 1,
      maxTokensPerMinute: 100000,
      maxConcurrent: 10,
    });
    await limiter.acquire(1);
    limiter.release();

    let acquired = false;
    const pending = limiter.acquire(1).then(() => {
      acquired = true;
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(acquired).toBe(false);
    await vi.advanceTimersByTimeAsync(31_000);
    await pending;
    expect(acquired).toBe(true);
  });

  it('withRateLimit releases the slot on success and on failure', async () => {
    const limiter = new RateLimiter({ maxConcurrent: 1 });
    await expect(withRateLimit(limiter, async () => 'ok')).resolves.toBe('ok');
    expect(limiter.getStatus().activeRequests).toBe(0);
    await expect(
      withRateLimit(limiter, async () => {
        throw new Error('fail');
      }),
    ).rejects.toThrow('fail');
    expect(limiter.getStatus().activeRequests).toBe(0);
  });
});
