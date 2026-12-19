import { ComponentFixture, TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { EventForm } from "./event-form";
import { CategoryService } from "@/core/services/category.service";
import { LocationService } from "@/core/services/location.service";
import { Category } from "@/core/models/category.model";
import { EventDetail, EventRequest } from "@/core/models/event.model";

describe("EventForm", () => {
  let fixture: ComponentFixture<EventForm>;
  let component: EventForm;
  let element: HTMLElement;
  let emitted: EventRequest[];

  const categories: Category[] = [
    { id: 1, name: "Konzert", slug: "konzert" },
    { id: 4, name: "Festival", slug: "festival" },
  ];

  const mockCategoryService = { getCategories: vi.fn() };
  const mockLocationService = { getCities: vi.fn() };

  /** Liefert einen datetime-local-Wert relativ zu jetzt. */
  const inDays = (days: number, hour = 18): string => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
  };

  /** Füllt alle Pflichtfelder mit gültigen Werten. */
  const fillValid = () => {
    component.name = "  Sommerfest  ";
    component.categoryId = 4;
    component.startDate = inDays(7);
    component.locationName = "Landiwiese";
    component.city = "Zürich";
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockCategoryService.getCategories.mockReturnValue(of(categories));
    mockLocationService.getCities.mockReturnValue(of(["Bern", "Zürich"]));

    await TestBed.configureTestingModule({
      imports: [EventForm],
      providers: [
        { provide: CategoryService, useValue: mockCategoryService },
        { provide: LocationService, useValue: mockLocationService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EventForm);
    component = fixture.componentInstance;
    emitted = [];
    component.submitted.subscribe((req) => emitted.push(req));
    fixture.detectChanges();
    element = fixture.nativeElement;
  });

  it("should load categories and cities", () => {
    expect(component.categories()).toEqual(categories);
    expect(component.cities()).toEqual(["Bern", "Zürich"]);
    const options = element.querySelectorAll("#category option");
    expect(options.length).toBe(3);
  });

  it("should show field errors and not emit when required fields are empty", () => {
    component.onSubmit();
    fixture.detectChanges();

    const errors = component.fieldErrors();
    expect(errors.name).toBeTruthy();
    expect(errors.categoryId).toBeTruthy();
    expect(errors.startDate).toBeTruthy();
    expect(errors.locationName).toBeTruthy();
    expect(errors.city).toBeTruthy();
    expect(element.querySelectorAll(".field-error").length).toBe(5);
    expect(element.querySelector(".error-msg")).toBeTruthy();
    expect(emitted).toHaveLength(0);
  });

  it("should reject a start date in the past", () => {
    fillValid();
    component.startDate = inDays(-1);
    component.onSubmit();

    expect(component.fieldErrors().startDate).toContain("Zukunft");
    expect(emitted).toHaveLength(0);
  });

  it("should reject an end date before the start date", () => {
    fillValid();
    component.endDate = inDays(6);
    component.onSubmit();

    expect(component.fieldErrors().endDate).toContain("nach dem Beginn");
    expect(emitted).toHaveLength(0);
  });

  it("should reject non-http URLs", () => {
    fillValid();
    component.ticketUrl = "javascript:alert(1)";
    component.imageUrl = "kein link";
    component.onSubmit();

    expect(component.fieldErrors().ticketUrl).toBeTruthy();
    expect(component.fieldErrors().imageUrl).toBeTruthy();
    expect(emitted).toHaveLength(0);
  });

  it("should emit a trimmed request when valid", () => {
    fillValid();
    component.ticketUrl = " https://example.ch/tickets ";

    component.onSubmit();

    expect(emitted).toEqual([
      {
        name: "Sommerfest",
        description: null,
        imageUrl: null,
        ticketUrl: "https://example.ch/tickets",
        startDate: `${inDays(7)}:00`,
        endDate: null,
        categoryId: 4,
        locationName: "Landiwiese",
        city: "Zürich",
      },
    ]);
  });

  it("should prefill the fields from an existing event", () => {
    const start = `${inDays(10)}:00`;
    const existing: EventDetail = {
      id: "evt1",
      name: "Herbstmarkt",
      description: "Regionale Produkte",
      imageUrl: "https://example.ch/bild.jpg",
      ticketUrl: null,
      startDate: start,
      endDate: null,
      categoryId: 1,
      categoryName: "Konzert",
      categorySlug: "konzert",
      locationName: "Bundesplatz",
      city: "Bern",
      country: "CH",
      latitude: null,
      longitude: null,
      favorited: false,
      editable: true,
    };

    fixture.componentRef.setInput("initial", existing);
    fixture.detectChanges();

    expect(component.name).toBe("Herbstmarkt");
    expect(component.categoryId).toBe(1);
    expect(component.description).toBe("Regionale Produkte");
    expect(component.startDate).toBe(start.slice(0, 16));
    expect(component.endDate).toBe("");
    expect(component.locationName).toBe("Bundesplatz");
    expect(component.city).toBe("Bern");
    expect(component.imageUrl).toBe("https://example.ch/bild.jpg");
    expect(component.ticketUrl).toBe("");

    component.onSubmit();
    expect(emitted[0].startDate).toBe(start);
    expect(emitted[0].categoryId).toBe(1);
  });

  it("should show the server error and use the given button labels", () => {
    fixture.componentRef.setInput("serverError", "Serverfehler");
    fixture.componentRef.setInput("submitLabel", "Änderungen speichern");
    fixture.detectChanges();

    expect(element.querySelector(".error-msg")?.textContent).toContain(
      "Serverfehler",
    );
    expect(element.querySelector(".submit")?.textContent).toContain(
      "Änderungen speichern",
    );
  });

  it("should emit cancelled when clicking cancel", () => {
    const cancelled = vi.fn();
    component.cancelled.subscribe(cancelled);

    (element.querySelector(".cancel") as HTMLButtonElement).click();

    expect(cancelled).toHaveBeenCalled();
  });
});
