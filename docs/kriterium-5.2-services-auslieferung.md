# Kriterium 5.2 — Services fuer die Auslieferung

Leitfaden: Wo ist was im Projekt, um dieses Kriterium abzuschliessen?

---

## Anforderung 1: Infrastruktur-Services (Reverse Proxy, Deploy auf Railway)

| Was                          | Wo                                                                 |
| ---------------------------- | ------------------------------------------------------------------ |
| Reverse Proxy (nginx)        | [`frontend/nginx.conf.tmpl`](../frontend/nginx.conf.tmpl)         |
| Railway-Stack-Definition     | [`.railway/railway.ts`](../.railway/railway.ts)                    |
| Deploy-Workflow (CI → Test)  | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) → `deploy-test` Job |
| Deploy-Workflow (Produktion) | [`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml) |
| Railway CLI Recipes          | [`justfile`](../justfile) → `railway-*` Gruppe                    |
| Runbook (komplett)           | [docs/Railway-Deployment.md](Railway-Deployment.md)                |

Architektur der Auslieferung:
```
Browser → HTTPS → Railway Frontend (nginx)
                     ├── /         → Angular SPA
                     ├── /healthz  → Health Check
                     └── /api/     → Proxy → Backend (Spring Boot, privates Netzwerk)
                                                └── PostgreSQL (privates Netzwerk)
```

- **nginx** dient als Reverse Proxy: statische Angular-Files + `/api`-Proxy zum Backend
- **Railway Private Network:** Backend und DB sind nicht oeffentlich erreichbar, nur das Frontend
- **HTTPS:** Automatisch von Railway bereitgestellt (kein eigenes Zertifikat noetig)

---

## Anforderung 2: Automatisierungstools (Terraform / IaC)

| Was                                | Wo                                                       |
| ---------------------------------- | -------------------------------------------------------- |
| Infrastructure as Code (Railway)   | [`.railway/railway.ts`](../.railway/railway.ts)          |
| IaC SDK Setup                      | [`package.json`](../package.json) (Root-Level, `railway` Dependency) |
| IaC README                         | [`.railway/README.md`](../.railway/README.md)            |
| Plan/Apply Befehle                 | `just railway-plan` / `just railway-apply`               |

Railway IaC ist das Equivalent zu Terraform:
- `railway config plan` → zeigt geplante Aenderungen (wie `terraform plan`)
- `railway config apply` → wendet Aenderungen an (wie `terraform apply`)
- Alles deklarativ in einer TypeScript-Datei definiert
- Secrets werden per `${{secret(...)}}` generiert und nie im Git gespeichert

---

## Anforderung 3: Dokumentation der Servicekonfiguration

| Dokument                    | Inhalt                                                       |
| --------------------------- | ------------------------------------------------------------ |
| [docs/Railway-Deployment.md](Railway-Deployment.md) | Komplettes Runbook: Setup, Deploy, Rollback, Troubleshooting |
| [.railway/README.md](../.railway/README.md)          | IaC-Erklaerung, Setup, Commands                             |
| [justfile](../justfile)                              | Alle `railway-*` Recipes mit Beschreibungen                  |
| [compose.yaml](../compose.yaml)                      | Lokale Service-Konfiguration (Docker Compose)                |
| [CLAUDE.md](../CLAUDE.md)                            | Architektur-Uebersicht des gesamten Projekts                 |
