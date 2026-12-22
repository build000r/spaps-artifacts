import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Express, Request, Response, NextFunction } from 'express';
import { loadConfig, type AppConfig } from './config.js';
import { ArtifactStore } from './db.js';
import { createApiRouter } from './routes.js';
import { ARTIFACT_AGENT_SKILL_MD } from '../shared/agent-skill.js';
import { renderAgentCliScript } from './cli-script.js';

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

  // LLM-native raw skill file for AI coding agents (Claude Code, Codex, Cursor, ChatGPT)
  app.get('/skill.md', (_req: Request, res: Response) => {
    res.type('text/markdown; charset=utf-8').status(200).send(ARTIFACT_AGENT_SKILL_MD);
  });

  // Zero-dependency Node 18+ CLI uploader so coding agents publish directly from the terminal
  app.get('/cli.mjs', (req: Request, res: Response) => {
    const host = req.get('host') || `localhost:${config.port}`;
    const baseUrl = (config.publicAppUrl || `${req.protocol}://${host}`).replace(/\/+$/, '');
    res.type('text/javascript; charset=utf-8').status(200).send(renderAgentCliScript(baseUrl));
  });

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
