import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { CircuitBreaker, CircuitOpenError } from '../src/circuitBreaker.js';
import { postJson } from '../src/client.js';
import { aggregateAnalysis } from '../src/relay.js';
import { buildRegistry } from '../src/registry.js';

const fail = async () => {
  throw new Error('boom');
};

function deferred() {
  let resolve!: (value: string) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeBreaker() {
  const clock = { time: 0 };
  const breaker = new CircuitBreaker('svc', {
    failureThreshold: 1,
    resetTimeoutMs: 1000,
    now: () => clock.time,
  });
  return { breaker, clock };
}

function statusFetch(status: number) {
  return vi.fn(async () => new Response('{}', { status }));
}

describe('half-open probe', () => {
  it('lets one of five simultaneous calls through', async () => {
    const { breaker, clock } = makeBreaker();
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    clock.time = 1000;

    const probe = deferred();
    const fn = vi.fn(() => probe.promise);
    const settled = Promise.allSettled(Array.from({ length: 5 }, () => breaker.execute(fn)));
    expect(breaker.getState()).toBe('half-open');
    probe.resolve('ok');
    const results = await settled;

    expect(fn).toHaveBeenCalledTimes(1);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      results.filter((r) => r.status === 'rejected' && r.reason instanceof CircuitOpenError),
    ).toHaveLength(4);
    expect(breaker.getState()).toBe('closed');
  });

  it('opens again for a full reset timeout when the probe fails', async () => {
    const { breaker, clock } = makeBreaker();
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    clock.time = 1000;
    await expect(breaker.execute(fail)).rejects.toThrow('boom');

    expect(breaker.getState()).toBe('open');
    clock.time = 1999;
    expect(breaker.getState()).toBe('open');
    clock.time = 2000;
    expect(breaker.getState()).toBe('half-open');
    await expect(breaker.execute(async () => 'ok')).resolves.toBe('ok');
  });

  it('ignores a late success from before the circuit opened', async () => {
    const { breaker } = makeBreaker();
    const slow = deferred();
    const late = breaker.execute(() => slow.promise);
    await expect(breaker.execute(fail)).rejects.toThrow('boom');

    slow.resolve('ok');
    await expect(late).resolves.toBe('ok');
    expect(breaker.getState()).toBe('open');
  });

  it('does not let a late failure postpone the next probe', async () => {
    const { breaker, clock } = makeBreaker();
    const slow = deferred();
    const late = breaker.execute(() => slow.promise);
    await expect(breaker.execute(fail)).rejects.toThrow('boom');

    clock.time = 500;
    slow.reject(new Error('late'));
    await expect(late).rejects.toThrow('late');
    clock.time = 1000;
    expect(breaker.getState()).toBe('half-open');
  });
});

describe('4xx responses', () => {
  it('calls a 400 once and keeps the circuit closed', async () => {
    const specialists = buildRegistry({ retries: 2, failureThreshold: 1 }).slice(0, 1);
    const fetchImpl = statusFetch(400);

    const result = await aggregateAnalysis('hi', specialists, {
      fetchImpl,
      delayImpl: async () => {},
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.results.stats).toEqual({
      status: 'unavailable',
      reason: 'request to http://localhost:4001/analyze failed with status 400',
    });
    expect(specialists[0]?.breaker.getState()).toBe('closed');
  });

  it.each([408, 429, 503])('retries a %i and counts it as a failure', async (status) => {
    const specialists = buildRegistry({ retries: 2, failureThreshold: 1 }).slice(0, 1);
    const fetchImpl = statusFetch(status);

    await aggregateAnalysis('hi', specialists, { fetchImpl, delayImpl: async () => {} });

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(specialists[0]?.breaker.getState()).toBe('open');
  });

  it('exposes the status on the error', async () => {
    const options = { timeoutMs: 1000, retries: 0, fetchImpl: statusFetch(404) };
    await expect(postJson('http://svc', {}, options)).rejects.toMatchObject({ status: 404 });
  });
});

describe('body errors', () => {
  it.each([
    ['{"text":', 400, 'invalid JSON body'],
    [JSON.stringify({ text: 'a'.repeat(300 * 1024) }), 413, 'body is larger than 256kb'],
  ])('answers JSON with CORS headers (case %#)', async (body, status, error) => {
    const app = createApp({ specialists: [] });
    const res = await request(app)
      .post('/analyze')
      .set('content-type', 'application/json')
      .send(body);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error });
    expect(res.headers['access-control-allow-origin']).toBe('*');
  });
});
