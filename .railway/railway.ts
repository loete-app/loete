import { defineRailway, image, project, service, volume } from "railway/iac";

/**
 * Railway Infrastructure as Code for the Löte stack.
 *
 * One file per environment — `railway config plan` / `apply` run against the
 * linked (or explicitly passed) environment. Two environments are intended:
 *
 *  - test       – seeded with demo data (`prod,testdata` profile), follows `:latest` images
 *  - production – no seeding, hardened secrets, optional pinned image tag
 *
 * Resources:
 *  - loete-db    PostgreSQL 17 with pgvector (parity with compose.yaml), private network only
 *  - backend     Spring Boot API from ghcr.io, health check on /api/actuator/health
 *  - frontend    Angular SPA served by nginx; proxies /api to the backend over the
 *                Railway private network, so no CORS configuration is needed.
 *
 * Secrets are never committed: JWT_SECRET and the database password are generated
 * once per environment (sealed) via ${{secret(...)}} generators. See
 * docs/Railway-Deployment.md for the full runbook.
 */
export default defineRailway((ctx) => {
  const isProduction = ctx.isEnvironment("production");

  // ── Database ────────────────────────────────────────────────────────────
  // Image + env vars mirror compose.yaml so local dev and Railway behave the same.
  const dbVolume = volume("loete-db-data");

  const db = service("loete-db", {
    source: image("pgvector/pgvector:pg17"),
    env: {
      POSTGRES_DB: "loete",
      POSTGRES_USER: "loete",
      // Generated once per environment, stored sealed on Railway — never in git.
      POSTGRES_PASSWORD: { generator: "${{secret(32)}}", isSealed: true },
    },
    volumeMounts: { "/var/lib/postgresql/data": dbVolume },
  });

  // ── Backend API ─────────────────────────────────────────────────────────
  const backend = service("backend", {
    source: image("ghcr.io/loete-app/loete/backend:latest"),
    env: {
      // Private-network address of the database (hostname derives from its service name).
      DATABASE_URL: "jdbc:postgresql://loete-db.railway.internal:5432/loete",
      DATABASE_USERNAME: "loete",
      DATABASE_PASSWORD: db.env.POSTGRES_PASSWORD,
      SPRING_PROFILES_ACTIVE: isProduction ? "prod" : "prod,testdata",
      // HS512 requires >= 64 bytes; generated per environment, sealed on Railway.
      JWT_SECRET: { generator: "${{secret(96)}}", isSealed: true },
      SERVER_PORT: "8080",
      // Enable once an OpenRouter key is configured (see docs/Railway-Deployment.md).
      VIBE_SEARCH_ENABLED: "false",
    },
    healthcheck: "/api/actuator/health",
  });

  // ── Frontend ────────────────────────────────────────────────────────────
  // nginx listens on a fixed port 4000 (see frontend/nginx.conf); the PORT
  // variable tells Railway which port to route and health-check.
  const frontend = service("frontend", {
    source: image("ghcr.io/loete-app/loete/frontend:latest"),
    env: {
      PORT: "4000",
    },
    healthcheck: "/healthz",
  });

  return project("loete", {
    resources: [db, backend, frontend],
    variables: { ignore: ["RAILWAY_*"] },
  });
});