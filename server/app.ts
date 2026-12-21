import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Express, Request, Response, NextFunction } from 'express';
import { loadConfig, type AppConfig } from './config.js';
import { ArtifactStore } from './db.js';
import { createApiRouter } from './routes.js';

export interface CreatedApp {
  app: Express;
  config: AppConfig;
  store: ArtifactStore;
  close: () => void;
}

export async function createApp(overrides: Partial<AppConfig> = {}): Promise<CreatedApp> {
  const config = loadConfig(overrides);
  const store = new ArtifactStore(config.dataDir);
  await store.seedIfEmpty();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  app.use('/api', createApiRouter(config, store));

  // Return JSON 404 for unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built client assets on the same origin in production
  const indexHtmlPath = path.join(config.clientDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(config.clientDistDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(indexHtmlPath);
    });
  }

  // Fallback error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return {
    app,
    config,
    store,
    close: () => store.close(),
  };
}
