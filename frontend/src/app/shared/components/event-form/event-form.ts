/**
 * Formular für das Erstellen und Bearbeiten eigener Events.
 *
 * Enthält die Abschnitte Allgemein, Datum & Zeit, Ort sowie Bild & Links,
 * lädt Kategorien und Städte-Vorschläge, validiert die Eingaben
 * clientseitig und gibt bei gültigen Eingaben einen fertigen
 * {@link EventRequest} über das `submitted`-Output aus. Das Speichern
 * selbst übernimmt die einbettende Seite.
 */
import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnInit,
  output,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  LucideAngularModule,
  CalendarPlus,
  Calendar,
  MapPin,
  Link,
  Info,
  Save,
} from "lucide-angular";
import { CategoryService } from "@/core/services/category.service";
import { LocationService } from "@/core/services/location.service";
import { Category } from "@/core/models/category.model";
import { EventDetail, EventRequest } from "@/core/models/event.model";

/** Mögliche Formularfelder mit eigener Fehlermeldung. */
type Field =
  | "name"
  | "categoryId"
  | "description"
  | "startDate"
  | "endDate"
  | "locationName"
  | "city"
  | "imageUrl"
  | "ticketUrl";

/** Maximale Länge der Beschreibung (entspricht der Backend-Validierung). */
const DESCRIPTION_MAX = 5000;

@Component({
  selector: "app-event-form",
  imports: [FormsModule, LucideAngularModule],
  template: `
    @if (bannerError(); as message) {
      <div class="error-msg" role="alert">{{ message }}</div>
    }

    <form (ngSubmit)="onSubmit()" novalidate>
      <section class="card">
        <h2>
          <i-lucide [img]="InfoIcon" [size]="16" />
          Allgemein
        </h2>
        <div class="field">
          <label for="name">Titel *</label>
          <input
            id="name"
            type="text"
            [(ngModel)]="name"
            name="name"
            maxlength="255"
            placeholder="z.B. Sommerfest am See"
            [class.invalid]="fieldErrors()['name']"
          />
          @if (fieldErrors()["name"]; as msg) {
            <p class="field-error">{{ msg }}</p>
          }
        </div>
        <div class="field">
          <label for="category">Kategorie *</label>
          <select
            id="category"
            [(ngModel)]="categoryId"
            name="categoryId"
            [class.invalid]="fieldErrors()['categoryId']"
          >
            <option [ngValue]="null" disabled>Kategorie wählen</option>
            @for (cat of categories(); track cat.id) {
              <option [ngValue]="cat.id">{{ cat.name }}</option>
            }
          </select>
          @if (fieldErrors()["categoryId"]; as msg) {
            <p class="field-error">{{ msg }}</p>
          }
        </div>
        <div class="field">
          <label for="description">Beschreibung</label>
          <textarea
            id="description"
            [(ngModel)]="description"
            name="description"
            rows="5"
            [attr.maxlength]="descriptionMax"
            placeholder="Worum geht es? Was erwartet die Besucher?"
            [class.invalid]="fieldErrors()['description']"
          ></textarea>
          <p class="hint">
            {{ description.length }} / {{ descriptionMax }} Zeichen
          </p>
          @if (fieldErrors()["description"]; as msg) {
            <p class="field-error">{{ msg }}</p>
          }
        </div>
      </section>

      <section class="card">
        <h2>
          <i-lucide [img]="CalendarIcon" [size]="16" />
          Datum &amp; Zeit
        </h2>
        <div class="grid">
          <div class="field">
            <label for="startDate">Beginn *</label>
            <input
              id="startDate"
              type="datetime-local"
              [(ngModel)]="startDate"
              name="startDate"
              [min]="minDate"
              [class.invalid]="fieldErrors()['startDate']"
            />
            @if (fieldErrors()["startDate"]; as msg) {
              <p class="field-error">{{ msg }}</p>
            }
          </div>
          <div class="field">
            <label for="endDate">Ende</label>
            <input
              id="endDate"
              type="datetime-local"
              [(ngModel)]="endDate"
              name="endDate"
              [min]="startDate || minDate"
              [class.invalid]="fieldErrors()['endDate']"
            />
            @if (fieldErrors()["endDate"]; as msg) {
              <p class="field-error">{{ msg }}</p>
            }
          </div>
        </div>
      </section>

      <section class="card">
        <h2>
          <i-lucide [img]="MapPinIcon" [size]="16" />
          Ort
        </h2>
        <div class="grid">
          <div class="field">
            <label for="locationName">Veranstaltungsort *</label>
            <input
              id="locationName"
              type="text"
              [(ngModel)]="locationName"
              name="locationName"
              maxlength="255"
              placeholder="z.B. Landiwiese"
              [class.invalid]="fieldErrors()['locationName']"
            />
            @if (fieldErrors()["locationName"]; as msg) {
              <p class="field-error">{{ msg }}</p>
            }
          </div>
          <div class="field">
            <label for="city">Stadt *</label>
            <input
              id="city"
              type="text"
              [(ngModel)]="city"
              name="city"
              maxlength="255"
              list="city-options"
              autocomplete="address-level2"
              placeholder="z.B. Zürich"
              [class.invalid]="fieldErrors()['city']"
            />
            <datalist id="city-options">
              @for (c of cities(); track c) {
                <option [value]="c"></option>
              }
            </datalist>
            @if (fieldErrors()["city"]; as msg) {
              <p class="field-error">{{ msg }}</p>
            }
          </div>
        </div>
      </section>

      <section class="card">
        <h2>
          <i-lucide [img]="LinkIcon" [size]="16" />
          Bild &amp; Links
        </h2>
        <div class="field">
          <label for="imageUrl">Bild-URL</label>
          <input
            id="imageUrl"
            type="url"
            [(ngModel)]="imageUrl"
            (ngModelChange)="previewFailed.set(false)"
            name="imageUrl"
            maxlength="1024"
            placeholder="https://..."
            [class.invalid]="fieldErrors()['imageUrl']"
          />
          @if (fieldErrors()["imageUrl"]; as msg) {
            <p class="field-error">{{ msg }}</p>
          }
          @if (isHttpUrl(imageUrl) && !previewFailed()) {
            <div class="preview">
              <img
                [src]="imageUrl.trim()"
                alt="Vorschau des Event-Bildes"
                (error)="previewFailed.set(true)"
              />
            </div>
          } @else if (previewFailed()) {
            <p class="hint">Das Bild konnte nicht geladen werden.</p>
          }
        </div>
        <div class="field">
          <label for="ticketUrl">Ticket- oder Info-Link</label>
          <input
            id="ticketUrl"
            type="url"
            [(ngModel)]="ticketUrl"
            name="ticketUrl"
            maxlength="1024"
            placeholder="https://..."
            [class.invalid]="fieldErrors()['ticketUrl']"
          />
          @if (fieldErrors()["ticketUrl"]; as msg) {
            <p class="field-error">{{ msg }}</p>
          }
        </div>
      </section>

      <div class="actions">
        <button type="button" class="cancel" (click)="cancelled.emit()">
          Abbrechen
        </button>
        <button type="submit" class="submit" [disabled]="submitting()">
          <i-lucide [img]="SubmitIcon()" [size]="16" />
          {{ submitting() ? submittingLabel() : submitLabel() }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .error-msg {
      background: color-mix(in srgb, #ef4444 15%, transparent);
      color: #ef4444;
      border: 1px solid color-mix(in srgb, #ef4444 30%, transparent);
      border-radius: var(--radius);
      padding: 0.625rem 0.875rem;
      font-size: 0.8125rem;
      margin-bottom: 1rem;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.5rem;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 1rem;
      margin: 0 0 1rem;
    }
    h2 i-lucide {
      color: color-mix(in srgb, var(--primary) 70%, transparent);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 1rem;
    }
    @media (max-width: 600px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    .field {
      margin-bottom: 1rem;
    }
    .field:last-child,
    .grid .field {
      margin-bottom: 0;
    }
    @media (max-width: 600px) {
      .grid .field:not(:last-child) {
        margin-bottom: 1rem;
      }
    }
    label {
      display: block;
      font-size: 0.8125rem;
      font-weight: 500;
      margin-bottom: 0.375rem;
      color: var(--foreground);
    }
    input,
    select,
    textarea {
      width: 100%;
      background: var(--background);
      color: var(--foreground);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.625rem 0.75rem;
      font-size: 0.875rem;
      font-family: inherit;
      outline: none;
      transition: border-color 0.15s;
      box-sizing: border-box;
    }
    input[type="datetime-local"] {
      color-scheme: dark;
    }
    select {
      cursor: pointer;
    }
    textarea {
      resize: vertical;
      min-height: 7rem;
      line-height: 1.5;
    }
    input:focus,
    select:focus,
    textarea:focus {
      border-color: var(--primary);
    }
    input::placeholder,
    textarea::placeholder {
      color: var(--muted-foreground);
    }
    .invalid,
    .invalid:focus {
      border-color: #ef4444;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--muted-foreground);
      margin: 0.375rem 0 0;
    }
    .field-error {
      font-size: 0.75rem;
      color: #ef4444;
      margin: 0.375rem 0 0;
    }
    .preview {
      margin-top: 0.75rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow: hidden;
      aspect-ratio: 16 / 9;
      max-height: 240px;
    }
    .preview img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
      margin-top: 0.5rem;
    }
    .cancel {
      background: transparent;
      color: var(--muted-foreground);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.625rem 1rem;
      font-size: 0.875rem;
      cursor: pointer;
      transition:
        color 0.15s,
        border-color 0.15s;
    }
    .cancel:hover {
      color: var(--foreground);
      border-color: var(--foreground);
    }
    .submit {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      background: var(--primary);
      color: var(--primary-foreground);
      border: none;
      border-radius: var(--radius);
      padding: 0.625rem 1.25rem;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    .submit:hover:not(:disabled) {
      opacity: 0.9;
    }
    .submit:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `,
})
export class EventForm implements OnInit {
  /** Service für das Laden der Kategorien. */
  private categoryService = inject(CategoryService);
  /** Service für die Städte-Vorschläge. */
  private locationService = inject(LocationService);

  /** Bestehendes Event zum Vorausfüllen (Bearbeiten-Modus). */
  readonly initial = input<EventDetail | null>(null);
  /** Beschriftung des Absende-Buttons. */
  readonly submitLabel = input("Speichern");
  /** Beschriftung des Absende-Buttons während des Speicherns. */
  readonly submittingLabel = input("Wird gespeichert...");
  /** Ob gerade gespeichert wird (deaktiviert den Absende-Button). */
  readonly submitting = input(false);
  /** Fehlermeldung der einbettenden Seite (z.B. Serverfehler). */
  readonly serverError = input<string | null>(null);

  /** Wird mit den validierten Daten ausgelöst. */
  readonly submitted = output<EventRequest>();
  /** Wird beim Klick auf "Abbrechen" ausgelöst. */
  readonly cancelled = output<void>();

  /** Eingabewert für den Titel. */
  name = "";
  /** Ausgewählte Kategorie-ID. */
  categoryId: number | null = null;
  /** Eingabewert für die Beschreibung. */
  description = "";
  /** Beginn im Format des datetime-local-Feldes (yyyy-MM-ddTHH:mm). */
  startDate = "";
  /** Ende im Format des datetime-local-Feldes (optional). */
  endDate = "";
  /** Name des Veranstaltungsortes. */
  locationName = "";
  /** Stadt des Veranstaltungsortes. */
  city = "";
  /** Optionale Bild-URL. */
  imageUrl = "";
  /** Optionale Ticket- bzw. Info-URL. */
  ticketUrl = "";

  /** Verfügbare Kategorien für die Auswahl. */
  categories = signal<Category[]>([]);
  /** Bekannte Städte als Vorschläge. */
  cities = signal<string[]>([]);
  /** Feldbezogene Validierungsfehler. */
  fieldErrors = signal<Partial<Record<Field, string>>>({});
  /** Fehlermeldung des Formulars (Validierung oder Laden der Kategorien). */
  formError = signal<string | null>(null);
  /** Ob die Bildvorschau nicht geladen werden konnte. */
  previewFailed = signal(false);

  /** Angezeigte Fehlermeldung: eigene Meldung vor der der Seite. */
  readonly bannerError = computed(() => this.formError() ?? this.serverError());

  /** Maximale Länge der Beschreibung. */
  readonly descriptionMax = DESCRIPTION_MAX;
  /** Frühester wählbarer Zeitpunkt (jetzt) im datetime-local-Format. */
  readonly minDate = toLocalInputValue(new Date());

  /** Icon für den Absende-Button (Speichern beim Bearbeiten). */
  readonly SubmitIcon = computed(() => (this.initial() ? Save : CalendarPlus));
  /** Kalender-Icon für den Datumsabschnitt. */
  readonly CalendarIcon = Calendar;
  /** Karten-Pin-Icon für den Ortsabschnitt. */
  readonly MapPinIcon = MapPin;
  /** Link-Icon für den Abschnitt Bild & Links. */
  readonly LinkIcon = Link;
  /** Info-Icon für den allgemeinen Abschnitt. */
  readonly InfoIcon = Info;

  constructor() {
    effect(() => {
      const ev = this.initial();
      if (ev) this.fill(ev);
    });
  }

  /** Lädt Kategorien und Städte-Vorschläge. */
  ngOnInit(): void {
    this.categoryService.getCategories().subscribe({
      next: (cats) => this.categories.set(cats),
      error: () =>
        this.formError.set(
          "Kategorien konnten nicht geladen werden. Bitte lade die Seite neu.",
        ),
    });
    this.locationService.getCities().subscribe({
      next: (cities) => this.cities.set(cities),
      error: () => this.cities.set([]),
    });
  }

  /**
   * Prüft, ob ein Wert eine absolute http(s)-URL ist.
   *
   * @param value der zu prüfende Wert
   * @returns true bei gültiger http(s)-URL
   */
  isHttpUrl(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed || /\s/.test(trimmed)) return false;
    try {
      const url = new URL(trimmed);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }

  /** Validiert das Formular und gibt bei Erfolg die Daten aus. */
  onSubmit(): void {
    this.formError.set(null);
    const errors = this.validate();
    this.fieldErrors.set(errors);

    if (Object.keys(errors).length > 0) {
      this.formError.set("Bitte überprüfe die markierten Felder.");
      return;
    }

    this.submitted.emit({
      name: this.name.trim(),
      description: this.description.trim() || null,
      imageUrl: this.imageUrl.trim() || null,
      ticketUrl: this.ticketUrl.trim() || null,
      startDate: withSeconds(this.startDate),
      endDate: this.endDate ? withSeconds(this.endDate) : null,
      categoryId: this.categoryId!,
      locationName: this.locationName.trim(),
      city: this.city.trim(),
    });
  }

  /**
   * Füllt das Formular mit den Daten eines bestehenden Events.
   *
   * @param ev das zu bearbeitende Event
   */
  private fill(ev: EventDetail): void {
    this.name = ev.name ?? "";
    this.categoryId = ev.categoryId;
    this.description = ev.description ?? "";
    this.startDate = toInputValue(ev.startDate);
    this.endDate = toInputValue(ev.endDate);
    this.locationName = ev.locationName ?? "";
    this.city = ev.city ?? "";
    this.imageUrl = ev.imageUrl ?? "";
    this.ticketUrl = ev.ticketUrl ?? "";
    this.previewFailed.set(false);
  }

  /**
   * Prüft alle Eingaben und liefert die Fehlermeldungen pro Feld.
   *
   * @returns Map von Feld zu Fehlermeldung (leer, wenn alles gültig ist)
   */
  private validate(): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};

    if (!this.name.trim()) {
      errors.name = "Bitte gib einen Titel ein.";
    }
    if (this.categoryId == null) {
      errors.categoryId = "Bitte wähle eine Kategorie.";
    }
    if (this.description.length > DESCRIPTION_MAX) {
      errors.description = `Die Beschreibung darf höchstens ${DESCRIPTION_MAX} Zeichen lang sein.`;
    }

    const start = this.startDate ? new Date(this.startDate) : null;
    if (!start || isNaN(start.getTime())) {
      errors.startDate = "Bitte wähle Datum und Uhrzeit für den Beginn.";
    } else if (start.getTime() <= Date.now()) {
      errors.startDate = "Der Beginn muss in der Zukunft liegen.";
    }

    if (this.endDate) {
      const end = new Date(this.endDate);
      if (isNaN(end.getTime())) {
        errors.endDate = "Bitte gib ein gültiges Enddatum ein.";
      } else if (start && end.getTime() <= start.getTime()) {
        errors.endDate = "Das Ende muss nach dem Beginn liegen.";
      }
    }

    if (!this.locationName.trim()) {
      errors.locationName = "Bitte gib den Veranstaltungsort an.";
    }
    if (!this.city.trim()) {
      errors.city = "Bitte gib die Stadt an.";
    }
    if (this.imageUrl.trim() && !this.isHttpUrl(this.imageUrl)) {
      errors.imageUrl = "Bitte gib eine gültige URL ein (https://...).";
    }
    if (this.ticketUrl.trim() && !this.isHttpUrl(this.ticketUrl)) {
      errors.ticketUrl = "Bitte gib eine gültige URL ein (https://...).";
    }

    return errors;
  }
}

/**
 * Formatiert ein Datum als Wert für ein datetime-local-Feld.
 *
 * @param date das Datum
 * @returns lokaler String im Format yyyy-MM-ddTHH:mm
 */
function toLocalInputValue(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/**
 * Ergänzt einen datetime-local-Wert um Sekunden, falls nötig.
 *
 * @param value Wert im Format yyyy-MM-ddTHH:mm oder yyyy-MM-ddTHH:mm:ss
 * @returns Wert im Format yyyy-MM-ddTHH:mm:ss
 */
function withSeconds(value: string): string {
  return value.length === 16 ? `${value}:00` : value;
}

/**
 * Wandelt einen ISO-String der API in einen datetime-local-Wert um.
 *
 * @param value ISO-String (yyyy-MM-ddTHH:mm[:ss]) oder null
 * @returns Wert im Format yyyy-MM-ddTHH:mm oder ein leerer String
 */
function toInputValue(value: string | null): string {
  return value ? value.slice(0, 16) : "";
}
