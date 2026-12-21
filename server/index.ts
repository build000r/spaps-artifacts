import { createApp } from './app.js';

async function main(): Promise<void> {
  const { app, config, close } = await createApp();

  const server = app.listen(config.port, () => {
    console.log(
      `[spaps-artifacts] listening on http://localhost:${config.port} (SPAPS API: ${config.spapsApiUrl})`,
    );
  });

  const shutdown = (): void => {
    server.close(() => {
      close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[spaps-artifacts] fatal startup error:', err);
  process.exit(1);
});
