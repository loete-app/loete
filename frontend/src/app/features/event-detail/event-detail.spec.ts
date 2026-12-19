import { ComponentFixture, TestBed } from "@angular/core/testing";
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
} from "@angular/router";
import { of } from "rxjs";
import { EventDetailPage } from "./event-detail";
import { EventService } from "@/core/services/event.service";
import { FavoriteService } from "@/core/services/favorite.service";
import { EventDetail } from "@/core/models/event.model";

describe("EventDetailPage", () => {
  let fixture: ComponentFixture<EventDetailPage>;
  let element: HTMLElement;

  const event: EventDetail = {
    id: "evt1",
    name: "Herbstmarkt",
    description: null,
    imageUrl: null,
    ticketUrl: null,
    startDate: "2099-10-01T10:00:00",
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
    editable: false,
  };

  const setup = async (editable: boolean) => {
    await TestBed.configureTestingModule({
      imports: [EventDetailPage],
      providers: [
        provideRouter([]),
        {
          provide: EventService,
          useValue: { getEvent: () => of({ ...event, editable }) },
        },
        {
          provide: FavoriteService,
          useValue: {
            init: vi.fn(),
            addFavorite: vi.fn(),
            removeFavorite: vi.fn(),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ id: "evt1" })),
            snapshot: { paramMap: convertToParamMap({ id: "evt1" }) },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EventDetailPage);
    fixture.detectChanges();
    element = fixture.nativeElement;
  };

  it("should show the edit link for the creator", async () => {
    await setup(true);

    const edit = element.querySelector("a.edit");
    expect(edit).toBeTruthy();
    expect(edit?.getAttribute("href")).toBe("/events/evt1/bearbeiten");
  });

  it("should not show the edit link for other users", async () => {
    await setup(false);

    expect(element.querySelector("h1")?.textContent).toContain("Herbstmarkt");
    expect(element.querySelector("a.edit")).toBeNull();
  });
});
