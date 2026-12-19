import { serve } from "@hono/node-server";

function assertProductionAuthGuard(
  appEnv: string | undefined,
  authMode: string | undefined,
): void {
  if (appEnv === "production" && authMode === "dev_bypass") {
    console.error(
      "FATAL: AUTH_MODE=dev_bypass is strictly forbidden when APP_ENV=production.",
    );
    process.exit(1);
  }
}

async function bootstrap(): Promise<void> {
  // Fail-Fast Boot Guard before loading env/app modules
  assertProductionAuthGuard(process.env.APP_ENV, process.env.AUTH_MODE);

  const [
    { env },
    { app, injectWebSocket },
    { disconnectPrisma },
    { disconnectRedis },
  ] = await Promise.all([
    import("./config/env.js"),
    import("./app.js"),
    import("./lib/prisma.js"),
    import("./lib/redis.js"),
  ]);

  assertProductionAuthGuard(env.APP_ENV, env.AUTH_MODE);

  const server = serve(
    {
      fetch: app.fetch,
      port: env.PORT,
    },
    (info) => {
      console.log(
        `Nideai API listening on http://0.0.0.0:${info.port} (env=${env.APP_ENV})`,
      );
    },
  );
  injectWebSocket(server);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}, shutting down Nideai API...`);
    server.close();
    await Promise.allSettled([disconnectPrisma(), disconnectRedis()]);
    process.exit(0);
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

bootstrap().catch((error: unknown) => {
  console.error("FATAL: failed to start Nideai API:", error);
  process.exit(1);
});
