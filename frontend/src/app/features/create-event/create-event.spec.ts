import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { of, throwError } from "rxjs";
import { CreateEvent } from "./create-event";
import { EventService } from "@/core/services/event.service";
import { CategoryService } from "@/core/services/category.service";
import { LocationService } from "@/core/services/location.service";
import { EventRequest } from "@/core/models/event.model";

describe("CreateEvent", () => {
  let fixture: ComponentFixture<CreateEvent>;
  let component: CreateEvent;
  let element: HTMLElement;
  let router: Router;

  const request: EventRequest = {
    name: "Sommerfest",
    description: null,
    imageUrl: null,
    ticketUrl: null,
    startDate: "2099-07-01T18:00:00",
    endDate: null,
    categoryId: 4,
    locationName: "Landiwiese",
    city: "Zürich",
  };

  const mockEventService = { createEvent: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();

    await TestBed.configureTestingModule({
      imports: [CreateEvent],
      providers: [
        provideRouter([]),
        { provide: EventService, useValue: mockEventService },
        { provide: CategoryService, useValue: { getCategories: () => of([]) } },
        { provide: LocationService, useValue: { getCities: () => of([]) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CreateEvent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    vi.spyOn(router, "navigate").mockResolvedValue(true);
    fixture.detectChanges();
    element = fixture.nativeElement;
  });

  it("should render the heading and the event form", () => {
    expect(element.querySelector("h1")?.textContent).toContain(
      "Event erstellen",
    );
    expect(element.querySelector("app-event-form")).toBeTruthy();
    expect(element.querySelector(".submit")?.textContent).toContain(
      "Event erstellen",
    );
  });

  it("should create the event and navigate to it", () => {
    mockEventService.createEvent.mockReturnValue(of({ id: "new123" }));

    component.create(request);

    expect(mockEventService.createEvent).toHaveBeenCalledWith(request);
    expect(router.navigate).toHaveBeenCalledWith(["/events", "new123"]);
    expect(component.loading()).toBe(false);
  });

  it("should show an error message when the server rejects the request", () => {
    mockEventService.createEvent.mockReturnValue(
      throwError(() => ({ status: 500 })),
    );

    component.create(request);
    fixture.detectChanges();

    expect(component.error()).toContain("nicht erstellt");
    expect(element.querySelector(".error-msg")).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
