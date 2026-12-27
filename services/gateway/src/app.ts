import express, { type NextFunction, type Request, type Response } from 'express';
import { checkHealth, type HealthDeps } from './health.js';
import { aggregateAnalysis, type RelayDeps } from './relay.js';
import type { SpecialistConfig } from './registry.js';

export const SERVICE_NAME = 'gateway';

export interface CreateAppOptions {
  specialists: SpecialistConfig[];
  relayDeps?: RelayDeps;
  healthDeps?: HealthDeps;
}

export function createApp({ specialists, relayDeps = {}, healthDeps = {} }: CreateAppOptions) {
  const app = express();
  // The dashboard runs on another port, so the browser needs these headers.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' });
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', async (_req: Request, res: Response) => {
    const health = await checkHealth(specialists, healthDeps);
    res.json(health);
  });

  app.post('/analyze', async (req: Request, res: Response) => {
    const { text } = req.body ?? {};
    if (typeof text !== 'string' || text.trim().length === 0) {
      res.status(400).json({ error: 'text field must be a non-empty string' });
      return;
    }

    const result = await aggregateAnalysis(text, specialists, relayDeps);
    res.status(result.status === 'degraded' ? 207 : 200).json(result);
  });

  app.use((error: { type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (error.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'invalid JSON body' });
    } else if (error.type === 'entity.too.large') {
      res.status(413).json({ error: 'body is larger than 256kb' });
    } else {
      console.error(error);
      res.status(500).json({ error: 'internal error' });
    }
  });

  return app;
}
