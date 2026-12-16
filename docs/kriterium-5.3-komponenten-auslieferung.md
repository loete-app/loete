# Kriterium 5.3 — Komponenten fuer die Auslieferung

Leitfaden: Wo ist was im Projekt, um dieses Kriterium abzuschliessen?

---

## Anforderung 1: Bereitstellung der Softwarekomponenten in den Umgebungen

| Komponente     | Image                                          | Definiert in                                       |
| -------------- | ---------------------------------------------- | -------------------------------------------------- |
| Backend        | `ghcr.io/loete-app/loete/backend:latest`       | [`.railway/railway.ts`](../.railway/railway.ts)    |
| Frontend       | `ghcr.io/loete-app/loete/frontend:latest`      | [`.railway/railway.ts`](../.railway/railway.ts)    |
| Datenbank      | `pgvector/pgvector:pg17`                       | [`.railway/railway.ts`](../.railway/railway.ts)    |

Deployment-Ablauf:
1. Push auf `main` → CI baut Images → Push nach ghcr.io (`:latest` + `:<sha>`)
2. Railway erkennt neues `:latest`-Digest → automatisches Redeploy in Test
3. Produktion: Manuell via `just railway-promote production backend frontend`

---

## Anforderung 2: Abhaengigkeiten korrekt installiert und konfiguriert

| Was                           | Wo                                                         |
| ----------------------------- | ---------------------------------------------------------- |
| Backend-Dependencies (Maven)  | [`backend/pom.xml`](../backend/pom.xml)                    |
| Frontend-Dependencies (pnpm)  | [`frontend/package.json`](../frontend/package.json)        |
| Frontend-Lockfile             | [`frontend/pnpm-lock.yaml`](../frontend/pnpm-lock.yaml)   |
| IaC SDK (Root)                | [`package.json`](../package.json)                          |
| Backend Dockerfile            | [`backend/Dockerfile`](../backend/Dockerfile)              |
| Frontend Dockerfile           | [`frontend/Dockerfile`](../frontend/Dockerfile)            |

Abhaengigkeits-Garantien:
- **Backend:** `./mvnw dependency:resolve` im Dockerfile → Maven Wrapper pinnt die Maven-Version, `pom.xml` pinnt alle Libraries
- **Frontend:** `pnpm install --frozen-lockfile` im Dockerfile → exakt die Versionen aus dem Lockfile
- **Docker Base-Images:** Per SHA256-Digest gepinnt (z.B. `eclipse-temurin:25-jdk-noble@sha256:...`)
- **DB-Migrationen:** Flyway in [`backend/src/main/resources/db/migration/`](../backend/src/main/resources/db/migration/) → Schema-Aenderungen sind versioniert und reproduzierbar

---

## Anforderung 3: Artefakt-Repositorium (Container Registry)

| Was                           | Wo                                                                        |
| ----------------------------- | ------------------------------------------------------------------------- |
| Container Registry            | GitHub Container Registry (`ghcr.io/loete-app/loete/`)                    |
| Build & Push Workflow         | [`.github/workflows/_build.yml`](../.github/workflows/_build.yml)         |
| Registry-Login in CI          | `docker/login-action` mit `GITHUB_TOKEN` (kein separater Credential noetig) |
| Image-Tags                    | `:latest` + `:<commit-sha>` pro Build                                     |
| Security-Scans der Images     | [`.github/workflows/_security-images.yml`](../.github/workflows/_security-images.yml) |

Statt GitLab Container Registry wird die **GitHub Container Registry (ghcr.io)** verwendet, da das Repo auf GitHub liegt. Gleiche Funktion:
- Automatischer Push bei jedem Merge auf `main`
- Versionierung ueber Git-SHA als Image-Tag
- Trivy-Scan auf Schwachstellen nach jedem Build
- Cosign-Signatur + SBOM + SLSA Build Provenance fuer Supply-Chain-Sicherheit
- Images oeffentlich unter `ghcr.io/loete-app/loete/{backend,frontend}` einsehbar
