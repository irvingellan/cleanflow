import { afterEach, describe, expect, it } from "vitest";
import { resetCurrentOrganizationId, setCurrentOrganizationId } from "../../services/organization/currentOrganization.js";
import { defaultHourlyRates, withHourlyServiceDefaults } from "./hourlyDefaults.js";

const blank = { clientMode: "FIXED", clientPrice: "", cleanerMode: "FIXED", cleanerPayout: "" };

describe("hourly prices suggested by the app", () => {
  afterEach(resetCurrentOrganizationId);

  it("suggests the first company's own rates to the first company", () => {
    expect(defaultHourlyRates()).toEqual({ client: "45", cleaner: "25" });
    expect(withHourlyServiceDefaults(blank, "MOVE_IN_OUT", {})).toMatchObject({ clientMode: "HOURLY", clientPrice: "45", cleanerPayout: "25" });
  });

  it("never shows them to another company: its fields start empty and its service types stay as they were", () => {
    setCurrentOrganizationId("example-studio");
    expect(defaultHourlyRates()).toEqual({ client: "", cleaner: "" });
    expect(withHourlyServiceDefaults(blank, "MOVE_IN_OUT", {})).toEqual(blank);
  });
});
