import {
  defineRailway,
  image,
  preserve,
  project,
  service,
  volume,
} from "railway/iac";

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

  // `test` follows main through Railway image auto-updates: CI holds no project token, so a push
  // to main only builds and pushes `:latest`, and Railway redeploys when the digest changes.
  // Production is excluded on purpose — promotion stays a manual action (docs §4.3, §6).
  const appImage = (imageName: string) =>
    isProduction ? image(imageName) : image(imageName, { autoUpdates: { type: "patch" } });

  // ── Database ────────────────────────────────────────────────────────────
  // Image + env vars mirror compose.yaml so local dev and Railway behave the same.
  // `region`/`sizeMB` are declared because Railway re-fills its own defaults for omitted
  // volume config on every apply, which makes each plan look like a destructive removal.
  // Raise sizeMB here (never shrink it) if the database outgrows this request.
  const dbVolume = volume("loete-db-data", { region: "iad", sizeMB: 500 });

  const db = service("loete-db", {
    source: image("pgvector/pgvector:pg17"),
    env: {
      POSTGRES_DB: "loete",
      POSTGRES_USER: "loete",
      // Generated once per environment, stored sealed on Railway — never in git.
      POSTGRES_PASSWORD: { generator: "${{secret(32)}}", isSealed: true },
      // Railway volume filesystems contain a `lost+found` directory, which makes initdb refuse to
      // start in /var/lib/postgresql/data ("directory exists but is not empty"). The official
      // image honours $PGDATA, so keep the data set one level below the mount point.
      PGDATA: "/var/lib/postgresql/data/pgdata",
    },
    volumeMounts: { "/var/lib/postgresql/data": dbVolume },
  });

  // ── Backend API ─────────────────────────────────────────────────────────
  const backend = service("backend", {
    source: appImage("ghcr.io/loete-app/loete/backend:latest"),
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
      // Origins allowed to call the API. The default in application.yml is only localhost:4200, so
      // a browser request from a deployed frontend — same-origin through nginx, but still carrying
      // an Origin header — was rejected with 403 "Invalid CORS request". `*.up.railway.app` covers
      // every generated service domain and any custom domain hosted under railway.app; add a
      // literal origin here too if you move the app to a domain outside of that.
      CORS_ORIGINS: isProduction
        ? "https://*.up.railway.app"
        : "http://localhost:4200,https://*.up.railway.app",
      // Third-party keys (Ticketmaster Discovery API, OpenRouter) are pasted in by the operator
      // after the first deploy and can never be generated here. Declaring them with preserve()
      // keeps this file from overwriting or removing them on later applies.
      TICKETMASTER_API_KEY: preserve(),
      EMBEDDINGS_API_KEY: preserve(),
    },
    healthcheck: "/api/actuator/health",
    // Serverless (formerly App-Sleeping): containers are stopped after a period of inactivity and
    // cold-booted on the next request — compute credits stop accruing while the stack sleeps.
    // Enabled in both environments; see docs/Railway-Deployment.md for wake-up latency and the
    // caveats (health-check pings do not keep services awake, outbound traffic counts as activity).
    deploy: { sleepApplication: true },
  });

  // ── Frontend ────────────────────────────────────────────────────────────
  // nginx listens on a fixed port 4000 (see frontend/nginx.conf); the PORT
  // variable tells Railway which port to route and health-check.
  const frontend = service("frontend", {
    source: appImage("ghcr.io/loete-app/loete/frontend:latest"),
    env: {
      PORT: "4000",
      // nginx /api proxy target — the image reads this at container start via envsubst
      // (see frontend/nginx.conf.tmpl). Without it the proxy resolves to the image default.
      BACKEND_HOST: "http://backend.railway.internal:8080",
    },
    healthcheck: "/healthz",
    deploy: { sleepApplication: true },
  });

  // `variables` defaults to managed: this file owns every variable on its services. Anything added
  // in the dashboard must be declared here (or listed under `ignore`) or it is removed on apply.
  return project("loete", {
    resources: [db, backend, frontend],
  });
});
