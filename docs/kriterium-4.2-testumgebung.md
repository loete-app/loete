# Kriterium 4.2 — Testumgebung

Leitfaden: Wo ist was im Projekt, um dieses Kriterium abzuschliessen?

---

## Anforderung 1: Konsistente Testumgebung, die Produktion widerspiegelt

Die Testumgebung auf Railway ist identisch zur Produktion aufgebaut — gleiche Services, gleiche Images, gleiche Datenbank. Der einzige Unterschied: Test seeded Demo-Daten.

| Was                        | Wo                                                                 |
| -------------------------- | ------------------------------------------------------------------ |
| IaC-Definition (beide Envs)| [`.railway/railway.ts`](../.railway/railway.ts)                    |
| Env-Unterschiede (test vs prod) | Zeile `ctx.isEnvironment("production")` in `railway.ts`       |
| Environment-Matrix         | [docs/Railway-Deployment.md](Railway-Deployment.md) → "Environment matrix" |
| Architektur-Diagramm       | [docs/Railway-Deployment.md](Railway-Deployment.md) → "Architecture" |

Konkret:
- **Test:** `SPRING_PROFILES_ACTIVE=prod,testdata` → 10 Demo-Events beim Start
- **Production:** `SPRING_PROFILES_ACTIVE=prod` → keine Seed-Daten
- Beide Envs nutzen dasselbe `ghcr.io/loete-app/loete/backend:latest` und `frontend:latest` Image
- Gleiche PostgreSQL-Version (`pgvector/pgvector:pg17`) in beiden Umgebungen

---

## Anforderung 2: Container- und Virtualisierungstechnologien (Docker)

| Was                       | Wo                                                |
| ------------------------- | ------------------------------------------------- |
| Backend-Dockerfile        | [`backend/Dockerfile`](../backend/Dockerfile)     |
| Frontend-Dockerfile       | [`frontend/Dockerfile`](../frontend/Dockerfile)   |
| Lokale Docker-Compose     | [`compose.yaml`](../compose.yaml)                 |
| nginx-Konfiguration       | [`frontend/nginx.conf.tmpl`](../frontend/nginx.conf.tmpl) |

Drei Ebenen der Container-Nutzung:
1. **Lokal:** `just up` startet PostgreSQL via Docker Compose, `just deploy` startet den gesamten Stack
2. **CI:** GitHub Actions baut die Docker-Images und pusht sie in die GitHub Container Registry
3. **Railway:** Zieht die fertigen Images aus ghcr.io und deployt sie als Container-Services

---

## Anforderung 3: Zugang fuer alle Teammitglieder

| Was                              | Wo / Wie                                                     |
| -------------------------------- | ------------------------------------------------------------ |
| Testumgebung-URL                 | Railway Dashboard oder `railway open` nach `railway link`    |
| Lokale Testumgebung starten      | `just deploy` (kein Railway-Account noetig)                  |
| Railway-Zugang einrichten        | [docs/Railway-Deployment.md](Railway-Deployment.md) → Phase 0 |
| Justfile-Befehle (Uebersicht)    | `just` (listet alle Recipes auf)                             |

Zugangswege:
- **Tester/Kunde:** Oeffentliche URL der Test-Umgebung auf Railway (HTTPS, automatisch von Railway bereitgestellt)
- **Entwickler:** Zusaetzlich CLI-Zugang via `railway login` + `railway link`, oder lokal via `just deploy`
- **Ohne Account:** Jeder kann lokal mit `just up && just dev-backend` und `just dev-frontend` die gesamte App starten
