import express, { type NextFunction, type Request, type Response } from 'express';
import { extractKeywords } from './extract.js';

export const SERVICE_NAME = 'keyword-service';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ service: SERVICE_NAME, status: 'ok' });
  });

  app.post('/analyze', (req: Request, res: Response) => {
    const { text, limit } = req.body ?? {};
    if (typeof text !== 'string') {
      res.status(400).json({ error: 'text field must be a string' });
      return;
    }
    if (limit !== undefined && (typeof limit !== 'number' || limit <= 0)) {
      res.status(400).json({ error: 'limit must be a positive number' });
      return;
    }
    res.json({ keywords: extractKeywords(text, limit) });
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
