# Sicherheit im Deployment-Pipeline

Dieses Dokument ordnet jede Sicherheitsebene aus der IPA-Präsentation einem konkreten Job in unserer CI/CD-Pipeline zu. Jede Spalte der Tabellen ist während der Demo nachprüfbar: **Ort** zeigt, wo das Ergebnis in GitHub sichtbar ist.

## Übersicht — alle Layer auf einen Blick

| Präsentations-Layer          | Tool                                           | Job (Workflow)                     | Ort des Ergebnisses                                   |
| ---------------------------- | ---------------------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| Shift-Left · SAST            | GitHub CodeQL                                  | `sast` (`_security-static.yml`)   | Security → Code scanning alerts                       |
| Shift-Left · Secret Scanning | gitleaks                                       | `secrets` (`_security-static.yml`) | Actions-Log; hard-fail bei Fund                      |
| Shift-Left · SCA             | OSV-Scanner ¹                                  | `deps` (`_security-static.yml`)   | Security → Code scanning alerts                       |
| IaC-Scanning                 | tfsec                                          | `iac` (`_security-static.yml`)    | Security → Code scanning alerts                       |
| Dockerfile Lint              | Hadolint                                       | `dockerfiles` (`_security-static.yml`) | Security → Code scanning alerts                  |
| Build · Container Scan       | Trivy                                          | `containers` (`_security-images.yml`, Matrix) | Security → Code scanning alerts            |
| Build · SBOM                 | Syft (Anchore)                                 | `supply-chain` (`_security-images.yml`)  | Actions → Run → Artifacts (`sbom-<component>.spdx.json`) |
| Build · Signierte Artefakte  | Cosign (Sigstore, keyless)                     | `supply-chain` (`_security-images.yml`)    | `ghcr.io` Image-Signatur; Rekor Transparency Log      |
| Build · SLSA Provenance      | `actions/attest-build-provenance`              | `supply-chain` (`_security-images.yml`) | Repo → Attestations                                   |
| Deploy · Secrets Management  | Railway-Sealed-Variablen (`${{secret(96)}}`); CI-Tokens als Repo-Secrets | `.railway/railway.ts` + Repo-Secrets | Railway-Projekt → Settings (Tokens / Variablen)        |
| Deploy · Least Privilege IAM | Pro Environment ein projekt-scoped Token; kein Account-Token in CI       | `_deploy-railway.yml`, `deploy-production.yml` | Actions-Log des Workflows                             |
| Runtime · DAST               | OWASP ZAP Baseline                             | `zap-baseline` (`dast.yml`)        | Actions → ZAP run → Artifact                          |
| Runtime · Monitoring         | Railway Logs/Metrics                            | Railway automatisch                | Railway-Dashboard → Service → Logs / Metrics           |

¹ OSV-Scanner nutzt dieselbe OSV/NVD-Datenbank wie OWASP Dependency-Check. Ein Tool deckt `pnpm-lock.yaml` und `pom.xml` ab.

## Datenbank-Migrationen

Frage aus dem Präsentations-Entwurf: _"Wo sind die Migrationen für die Datenbank?"_

- **Ort:** `backend/src/main/resources/db/migration/`
- **Dateien:** `V1__initial_schema.sql` bis `V8__add_event_creator.sql`
- **Konvention:** `V{nummer}__snake_case_beschreibung.sql`
- **Konfiguration:** `backend/src/main/resources/application.yml` unter `spring.flyway` (enabled, baseline-on-migrate = true).

### Ausführung in der Pipeline

1. **Flyway beim Boot (einziger Mechanismus)** — Spring Boot führt `flyway migrate` beim Start des
   Containers aus; die DB-Credentials kommen aus der sealed-Variablen auf `loete-db` und werden vom
   Backend referenziert — nie im Repo, nie im Workflow-Log.
2. **Health-Check blockiert kaputte Releases** — Railway promoted eine neue Deployment-Revision erst,
   wenn `/api/actuator/health` 2xx antwortet. Schlägt eine Migration fehl, bleibt die alte Revision
   aktiv; es kann keine tote oder ungesunde Revision entstehen.

Damit ist die Migration **automatisiert und atomar pro Deployment** — ohne separaten Migrate-Job,
ohne Datenbanktunnel und ohne Credentials in der CI-Umgebung.

## Verifikations-Kommandos (live auf der Bühne)

### 1. Cosign-Signatur prüfen

```sh
IMAGE="ghcr.io/loete-app/loete/backend"
DIGEST=<Digest aus dem Build-Log von _build.yml; Format sha256:…>

cosign verify "$IMAGE@$DIGEST" \
  --certificate-identity-regexp "https://github.com/loete-app/loete/\.github/workflows/_security-images\.yml@refs/heads/main" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Erwartete Ausgabe: Transparency-Log-Eintrag mit OIDC-Identity, die auf unseren Workflow zeigt. Das beweist: dieses Image wurde von genau diesem Workflow auf `main` gebaut, nicht lokal gepusht.

### 2. SLSA-Provenance prüfen

```sh
gh attestation verify oci://$IMAGE@$DIGEST --repo <OWNER>/loete
```

### 3. SBOM einsehen

```sh
gh run download <RUN_ID> --pattern 'sbom-backend.spdx.json'   # oder sbom-frontend
syft cat sbom-backend.spdx.json | jq -r '.artifacts[] | "\(.name) \(.licensesInfo)"'
```

Enthält jede direkte und transitive Dependency des signierten Images. Alternativ lokal reproduzierbar:
`syft "ghcr.io/loete-app/loete/backend@<Digest>"`.

### 4. Findings in der Security-Tab

Repo → **Security** → **Code scanning alerts**. Filter `Tool`:

- `CodeQL` → SAST Findings
- `OSV-Scanner` → verwundbare Dependencies
- `Trivy` → Container-Image CVEs
- `Hadolint` → Dockerfile Anti-Patterns
- `tfsec` → Terraform-Anti-Pattern in `infra/` (nur gescannt, nicht mehr angewendet — siehe unten)

> **Hinweis zu `infra/`:** Der GCP-Terraform-Baum wird von CI nur noch *gescannt*, nie mehr applied —
> das Deployment läuft vollständig über Railway IaC (`.railway/railway.ts`). Die Verifikation der
> eigentlichen Infrastruktur-Changes übernimmt `_deploy-railway.yml` per `config plan` (Dry-Run,
> Abbruch bei Destroy) vor jedem Apply.

## Was ist bewusst _nicht_ in der Pipeline

| Thema                                            | Warum nicht                                                                | Was wir stattdessen zeigen                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Falco (Runtime Protection)                       | Falco ist ein Kubernetes-eBPF-Tool; wir laufen auf Railway Services (serverless). | Railway Logs + Metrics decken Runtime-Anomalien ab.                                                        |
| OWASP Dependency-Check zusätzlich zu OSV-Scanner | Doppelte Abdeckung, 3× CI-Zeit.                                            | OSV-Scanner nutzt dieselbe Datenbank-Quelle.                                                                             |
| Hard-Fail-Gates bei neuen Scannern               | Demo soll grün laufen; Findings sind sichtbar, blockieren aber nicht.      | `secrets` (gitleaks) ist die einzige Ausnahme — hier blockieren wir, weil ein Secret-Commit immer kritisch ist. |

## Pipeline-Ausführung (Deployment-Strategie)

Die Pipeline deployt über **Railway Infrastructure as Code** und ersetzt Revisionen ohne Downtime:

- CI läuft auf jedem Push zu `main`: Tests → Images (`_build.yml`) → Deploy auf **`test`**
  (`_deploy-railway.yml`).
- **`production`** wird nie automatisch deployed: Promotion ist ein manuell bestätigter Workflow
  (`deploy-production.yml`), der erst die current `:latest`-Images übernimmt.
- Jeder CI-Deploy prüft, dass das laufende Image exakt den Digest dieses Commits hat, und probeet
  `/healthz`, `/api/actuator/health` sowie `/api/categories` mit einem `Origin`-Header — ein `403`
  bedeutet einen regressierten CORS-Schutz und bricht den Job ab.
- Blue/Green oder Canary wären über Railway-Traffic-Splitting erreichbar, sind aber für diesen Umfang
  überdimensioniert — im Slide-Deck als "nächste Ausbaustufe" referenziert.
