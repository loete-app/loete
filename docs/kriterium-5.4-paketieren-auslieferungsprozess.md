# Kriterium 5.4 — Paketieren / Auslieferungsprozess

Leitfaden: Wo ist was im Projekt, um dieses Kriterium abzuschliessen?

---

## Anforderung 1: Installationspakete (Docker Container)

| Paket            | Dockerfile                                     | Resultat                                              |
| ---------------- | ---------------------------------------------- | ----------------------------------------------------- |
| Backend          | [`backend/Dockerfile`](../backend/Dockerfile)  | Multi-Stage: JDK-Build → Distroless JRE Runtime       |
| Frontend         | [`frontend/Dockerfile`](../frontend/Dockerfile)| Multi-Stage: Node-Build → nginx-unprivileged Runtime   |

Beide Dockerfiles nutzen **Multi-Stage Builds**:
- **Build-Stage:** Kompiliert den Code mit allen Dev-Dependencies
- **Runtime-Stage:** Minimales Image ohne Build-Tools, nur das fertige Artefakt
- Backend laeuft als `nonroot`-User auf Distroless, Frontend als unprivilegierter nginx

Lokaler Test der Container:
```bash
just deploy-build    # Baut und startet den gesamten Stack (postgres + backend + frontend)
```

---

## Anforderung 2: Pakete sind getestet

| Pruefung                        | Wo                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------- |
| Unit-Tests (vor dem Build)      | [`.github/workflows/_frontend.yml`](../.github/workflows/_frontend.yml) / [`_backend.yml`](../.github/workflows/_backend.yml) |
| Lint + Typecheck + Format       | Gleiche Workflows, auch lokal via `just check`                               |
| Security-Scan (Trivy)           | [`.github/workflows/_security-images.yml`](../.github/workflows/_security-images.yml) |
| Health Checks nach Deploy       | Railway Health Checks: `/api/actuator/health` (Backend), `/healthz` (Frontend) |
| Lokaler Integrationstest        | `just deploy-build` → manuell testen oder `just test-e2e`                    |

CI-Pipeline-Reihenfolge (siehe [`ci.yml`](../.github/workflows/ci.yml)):
```
1. frontend (lint, typecheck, test)  ─┐
2. backend (checkstyle, test)         ├─► 3. build (Docker images → ghcr.io)
   security-static (CodeQL, etc.)     ┘         │
                                                 ├─► 4. security-images (Trivy, SBOM, Cosign)
                                                 └─► 5. deploy-test (Railway)
```

Images werden **nur nach bestandenen Tests** gebaut und gepusht.

---

## Anforderung 3: Dokumentation des Deployment-Prozesses

| Dokument                                              | Inhalt                                              |
| ----------------------------------------------------- | --------------------------------------------------- |
| [docs/Railway-Deployment.md](Railway-Deployment.md)   | Komplettes Runbook: Phase 0–6, Setup bis Rollback   |
| [.railway/README.md](../.railway/README.md)           | IaC-Erklaerung und Quick-Start                      |
| [`justfile`](../justfile)                             | Alle Befehle mit Beschreibungen (`just` fuer Liste) |
| [`compose.yaml`](../compose.yaml)                     | Lokaler Stack (1:1 Abbild der Produktion)           |

### Deployment-Prozess zusammengefasst

**Test-Umgebung (automatisch):**
1. Entwickler pusht auf `main`
2. CI prueft, baut Docker-Images, pusht nach `ghcr.io`
3. Railway erkennt neues `:latest`-Digest → automatisches Redeploy

**Produktion (manuell):**
1. Test-Umgebung verifizieren
2. `just railway-promote production backend frontend` ausfuehren
3. Health Checks pruefen: `just railway-status production backend frontend`

**Rollback:**
- Image auf vorherigen SHA-Tag zuruecksetzen (dokumentiert in Railway-Deployment.md)
