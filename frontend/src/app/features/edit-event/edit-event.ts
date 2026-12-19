/**
 * Seite zum Bearbeiten eines eigenen Events.
 *
 * Lädt das Event, prüft, ob der eingeloggte Benutzer es erstellt hat,
 * füllt das gemeinsame Event-Formular vor und leitet nach dem Speichern
 * auf die Detailseite zurück. Nur für eingeloggte Benutzer.
 */
import { Component, inject, OnInit, signal } from "@angular/core";
import { Location } from "@angular/common";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { LucideAngularModule, ArrowLeft, AlertTriangle } from "lucide-angular";
import { EventService } from "@/core/services/event.service";
import { SeoService } from "@/core/services/seo.service";
import { EventDetail, EventRequest } from "@/core/models/event.model";
import { EventForm } from "@/shared/components/event-form/event-form";

@Component({
  selector: "app-edit-event",
  imports: [LucideAngularModule, RouterLink, EventForm],
  template: `
    <div class="page">
      <button class="back" type="button" (click)="goBack()">
        <i-lucide [img]="BackIcon" [size]="16" />
        Zurück
      </button>

      @if (loading()) {
        <p class="state">Event wird geladen...</p>
      } @else if (loadError(); as message) {
        <div class="notice">
          <i-lucide [img]="AlertIcon" [size]="40" />
          <h2>{{ message }}</h2>
          @if (event(); as ev) {
            <a [routerLink]="['/events', ev.id]" class="notice-link">
              Zum Event
            </a>
          } @else {
            <a routerLink="/" class="notice-link">Zu den Events</a>
          }
        </div>
      } @else if (event(); as ev) {
        <header class="head">
          <h1>Event bearbeiten</h1>
          <p class="subtitle">
            Passe die Angaben zu „{{ ev.name }}“ an. Felder mit * sind
            Pflichtfelder.
          </p>
        </header>

        <app-event-form
          [initial]="ev"
          submitLabel="Änderungen speichern"
          submittingLabel="Wird gespeichert..."
          [submitting]="saving()"
          [serverError]="error()"
          (submitted)="save(ev.id, $event)"
          (cancelled)="goBack()"
        />
      }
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
    .state {
      color: var(--muted-foreground);
      text-align: center;
      padding: 4rem 0;
    }
    .notice {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
      text-align: center;
      padding: 4rem 1rem;
      color: var(--muted-foreground);
    }
    .notice h2 {
      font-size: 1.125rem;
      color: var(--foreground);
      margin: 0;
    }
    .notice-link {
      color: var(--primary);
      font-size: 0.875rem;
      text-decoration: none;
    }
    .notice-link:hover {
      text-decoration: underline;
    }
  `,
})
export class EditEvent implements OnInit {
  /** Service für das Laden und Speichern von Events. */
  private eventService = inject(EventService);
  /** Service für SEO-Meta-Tags. */
  private seo = inject(SeoService);
  /** Aktuelle Route für die Event-ID. */
  private route = inject(ActivatedRoute);
  /** Router für die Weiterleitung nach dem Speichern. */
  private router = inject(Router);
  /** Angular Location-Service für die Zurück-Navigation. */
  private location = inject(Location);

  /** Das zu bearbeitende Event. */
  event = signal<EventDetail | null>(null);
  /** Ladezustand beim Laden des Events. */
  loading = signal(true);
  /** Fehlermeldung, falls das Event nicht bearbeitet werden kann. */
  loadError = signal<string | null>(null);
  /** Ladezustand während des Speicherns. */
  saving = signal(false);
  /** Fehlermeldung beim Speichern. */
  error = signal<string | null>(null);

  /** Zurück-Pfeil-Icon. */
  readonly BackIcon = ArrowLeft;
  /** Warn-Icon für Fehlerzustände. */
  readonly AlertIcon = AlertTriangle;

  /** Lädt das Event und prüft die Bearbeitungsberechtigung. */
  ngOnInit(): void {
    this.seo.set("Event bearbeiten", "Bearbeite dein eigenes Event auf Löte.");
    const id = this.route.snapshot.paramMap.get("id");
    if (!id) {
      this.loading.set(false);
      this.loadError.set("Event nicht gefunden.");
      return;
    }

    this.eventService.getEvent(id).subscribe({
      next: (ev) => {
        this.event.set(ev);
        if (!ev.editable) {
          this.loadError.set(
            "Du kannst nur Events bearbeiten, die du selbst erstellt hast.",
          );
        }
        this.loading.set(false);
      },
      error: (err) => {
        this.loadError.set(
          err?.status === 404
            ? "Event nicht gefunden."
            : "Event konnte nicht geladen werden.",
        );
        this.loading.set(false);
      },
    });
  }

  /** Navigiert zur vorherigen Seite. */
  goBack(): void {
    this.location.back();
  }

  /**
   * Speichert die Änderungen und navigiert zur Detailseite.
   *
   * @param id die Event-ID
   * @param request die validierten Formulardaten
   */
  save(id: string, request: EventRequest): void {
    this.error.set(null);
    this.saving.set(true);
    this.eventService.updateEvent(id, request).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.router.navigate(["/events", updated.id]);
      },
      error: (err) => {
        this.saving.set(false);
        if (err?.status === 400) {
          this.error.set(
            "Einige Angaben sind ungültig. Bitte überprüfe deine Eingaben.",
          );
        } else if (err?.status === 403) {
          this.error.set(
            "Du kannst nur Events bearbeiten, die du selbst erstellt hast.",
          );
        } else if (err?.status === 404) {
          this.error.set(
            "Das Event oder die gewählte Kategorie existiert nicht mehr.",
          );
        } else {
          this.error.set(
            "Die Änderungen konnten nicht gespeichert werden. Bitte versuche es erneut.",
          );
        }
      },
    });
  }
}
