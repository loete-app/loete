import { ComponentFixture, TestBed } from "@angular/core/testing";
import {
  ActivatedRoute,
  Router,
  convertToParamMap,
  provideRouter,
} from "@angular/router";
import { of, throwError } from "rxjs";
import { EditEvent } from "./edit-event";
import { EventService } from "@/core/services/event.service";
import { CategoryService } from "@/core/services/category.service";
import { LocationService } from "@/core/services/location.service";
import { EventDetail, EventRequest } from "@/core/models/event.model";

describe("EditEvent", () => {
  let fixture: ComponentFixture<EditEvent>;
  let component: EditEvent;
  let element: HTMLElement;
  let router: Router;

  const ownEvent: EventDetail = {
    id: "evt1",
    name: "Herbstmarkt",
    description: "Regionale Produkte",
    imageUrl: null,
    ticketUrl: null,
    startDate: "2099-10-01T10:00:00",
    endDate: "2099-10-01T17:00:00",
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

  const request: EventRequest = {
    name: "Herbstmarkt",
    description: "Neu",
    imageUrl: null,
    ticketUrl: null,
    startDate: "2099-10-02T10:00:00",
    endDate: null,
    categoryId: 1,
    locationName: "Bundesplatz",
    city: "Bern",
  };

  const mockEventService = { getEvent: vi.fn(), updateEvent: vi.fn() };

  const setup = async (event: EventDetail | null, status = 200) => {
    mockEventService.getEvent.mockReturnValue(
      event ? of(event) : throwError(() => ({ status })),
    );

    await TestBed.configureTestingModule({
      imports: [EditEvent],
      providers: [
        provideRouter([]),
        { provide: EventService, useValue: mockEventService },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: "evt1" }) },
          },
        },
        {
          provide: CategoryService,
          useValue: {
            getCategories: () =>
              of([{ id: 1, name: "Konzert", slug: "konzert" }]),
          },
        },
        { provide: LocationService, useValue: { getCities: () => of([]) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EditEvent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    vi.spyOn(router, "navigate").mockResolvedValue(true);
    fixture.detectChanges();
    element = fixture.nativeElement;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should load the event and prefill the form", async () => {
    await setup(ownEvent);

    expect(mockEventService.getEvent).toHaveBeenCalledWith("evt1");
    expect(element.querySelector("h1")?.textContent).toContain(
      "Event bearbeiten",
    );
    const nameInput = element.querySelector("#name") as HTMLInputElement;
    await fixture.whenStable();
    expect(nameInput.value).toBe("Herbstmarkt");
    expect(element.querySelector(".submit")?.textContent).toContain(
      "Änderungen speichern",
    );
  });

  it("should show a notice instead of the form for foreign events", async () => {
    await setup({ ...ownEvent, editable: false });

    expect(element.querySelector("app-event-form")).toBeNull();
    expect(element.querySelector(".notice h2")?.textContent).toContain(
      "selbst erstellt",
    );
    const link = element.querySelector(".notice-link");
    expect(link?.getAttribute("href")).toBe("/events/evt1");
  });

  it("should show not found when the event does not exist", async () => {
    await setup(null, 404);

    expect(element.querySelector(".notice h2")?.textContent).toContain(
      "nicht gefunden",
    );
  });

  it("should save the changes and navigate to the event", async () => {
    await setup(ownEvent);
    mockEventService.updateEvent.mockReturnValue(of(ownEvent));

    component.save("evt1", request);

    expect(mockEventService.updateEvent).toHaveBeenCalledWith("evt1", request);
    expect(router.navigate).toHaveBeenCalledWith(["/events", "evt1"]);
    expect(component.saving()).toBe(false);
  });

  it("should show an error when saving is forbidden", async () => {
    await setup(ownEvent);
    mockEventService.updateEvent.mockReturnValue(
      throwError(() => ({ status: 403 })),
    );

    component.save("evt1", request);
    fixture.detectChanges();

    expect(component.error()).toContain("selbst erstellt");
    expect(element.querySelector(".error-msg")).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
