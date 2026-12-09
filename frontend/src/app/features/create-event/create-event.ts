/**
 * Seite zum Erstellen eines eigenen Events.
 *
 * Bettet das gemeinsame Event-Formular ein und leitet nach erfolgreicher
 * Erstellung auf die Detailseite des neuen Events weiter.
 * Nur für eingeloggte Benutzer.
 */
import { Component, inject, OnInit, signal } from "@angular/core";
import { Location } from "@angular/common";
import { Router } from "@angular/router";
import { LucideAngularModule, ArrowLeft } from "lucide-angular";
import { EventService } from "@/core/services/event.service";
import { SeoService } from "@/core/services/seo.service";
import { EventRequest } from "@/core/models/event.model";
import { EventForm } from "@/shared/components/event-form/event-form";

@Component({
  selector: "app-create-event",
  imports: [LucideAngularModule, EventForm],
  template: `
    <div class="page">
      <button class="back" type="button" (click)="goBack()">
        <i-lucide [img]="BackIcon" [size]="16" />
        Zurück
      </button>

      <header class="head">
        <h1>Event erstellen</h1>
        <p class="subtitle">
          Teile dein eigenes Event mit allen auf Löte. Felder mit * sind
          Pflichtfelder.
        </p>
      </header>

      <app-event-form
        submitLabel="Event erstellen"
        submittingLabel="Wird erstellt..."
        [submitting]="loading()"
        [serverError]="error()"
        (submitted)="create($event)"
        (cancelled)="goBack()"
      />
    </div>
  `,
  styles: `
    .page {
      max-width: 720px;
      margin: 0 auto;
      padding: 1.5rem;
    }
    .back {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      background: transparent;
      color: var(--muted-foreground);
      border: none;
      padding: 0.5rem 0;
      margin-bottom: 1rem;
      font-size: 0.875rem;
      cursor: pointer;
    }
    .back:hover {
      color: var(--foreground);
    }
    .head {
      margin-bottom: 1.5rem;
    }
    .head h1 {
      font-size: 1.75rem;
      margin: 0 0 0.25rem;
    }
    .subtitle {
      color: var(--muted-foreground);
      font-size: 0.9375rem;
      margin: 0;
    }
  `,
})
export class CreateEvent implements OnInit {
  /** Service für das Erstellen von Events. */
  private eventService = inject(EventService);
  /** Service für SEO-Meta-Tags. */
  private seo = inject(SeoService);
  /** Router für die Weiterleitung nach dem Erstellen. */
  private router = inject(Router);
  /** Angular Location-Service für die Zurück-Navigation. */
  private location = inject(Location);

  /** Fehlermeldung beim Speichern. */
  error = signal<string | null>(null);
  /** Ladezustand während des Speicherns. */
  loading = signal(false);

  /** Zurück-Pfeil-Icon. */
  readonly BackIcon = ArrowLeft;

  /** Setzt die Meta-Tags. */
  ngOnInit(): void {
    this.seo.set("Event erstellen", "Erstelle dein eigenes Event auf Löte.");
  }

  /** Navigiert zur vorherigen Seite. */
  goBack(): void {
    this.location.back();
  }

  /**
   * Erstellt das Event und navigiert zur Detailseite.
   *
   * @param request die validierten Formulardaten
   */
  create(request: EventRequest): void {
    this.error.set(null);
    this.loading.set(true);
    this.eventService.createEvent(request).subscribe({
      next: (created) => {
        this.loading.set(false);
        this.router.navigate(["/events", created.id]);
      },
      error: (err) => {
        this.loading.set(false);
        if (err?.status === 400) {
          this.error.set(
            "Einige Angaben sind ungültig. Bitte überprüfe deine Eingaben.",
          );
        } else if (err?.status === 404) {
          this.error.set("Die gewählte Kategorie existiert nicht mehr.");
        } else {
          this.error.set(
            "Das Event konnte nicht erstellt werden. Bitte versuche es erneut.",
          );
        }
      },
    });
  }
}
