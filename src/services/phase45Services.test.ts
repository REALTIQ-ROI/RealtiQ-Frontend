import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "../lib/axios";
import { avmService } from "./avmService";
import { group07Service } from "./group07Service";
import { phase45Cache } from "../features/phase45/cache";
vi.mock("../lib/axios", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  ApiRequestError: class ApiRequestError extends Error {
    status?: number;
  },
}));
const valuation = {
  publicReference: "RTQ-AVM-1",
  purpose: "buyer_research",
  status: "completed",
  asOf: "2026-08-28T10:30:00Z",
  currency: "NGN",
  confidence: "medium",
} as const;
describe("Phase 4–5 services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    phase45Cache.clear();
    localStorage.setItem(
      "user",
      JSON.stringify({ _id: "user-1", role: "buyer" }),
    );
  });
  it("sends and reuses the caller-supplied idempotency key", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { valuation } });
    await avmService.evaluate(
      { propertyReference: "RTQ-PROP-1", purpose: "buyer_research" },
      "stable-key",
    );
    await avmService.evaluate(
      { propertyReference: "RTQ-PROP-1", purpose: "buyer_research" },
      "stable-key",
    );
    expect(api.post).toHaveBeenNthCalledWith(
      2,
      "/avm/v1/valuations",
      { propertyReference: "RTQ-PROP-1", purpose: "buyer_research" },
      { headers: { "Idempotency-Key": "stable-key" } },
    );
  });
  it("rejects a future as-of date before making an AVM request", async () => {
    await expect(
      avmService.evaluate(
        {
          propertyReference: "RTQ-PROP-1",
          purpose: "buyer_research",
          asOf: "2999-01-01T00:00:00Z",
        },
        "key",
      ),
    ).rejects.toThrow(/future/);
    expect(api.post).not.toHaveBeenCalled();
  });
  it("preserves valuation history pagination and as-of params", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        valuations: [valuation],
        pagination: { page: 1, limit: 20, total: 1, pages: 1 },
      },
    });
    const result = await avmService.history("RTQ-PROP-1", {
      page: 1,
      limit: 20,
      asOf: "2026-08-28T23:59:59Z",
    });
    expect(api.get).toHaveBeenCalledWith(
      "/avm/v1/properties/RTQ-PROP-1/valuations",
      { params: { page: 1, limit: 20, asOf: "2026-08-28T23:59:59Z" } },
    );
    expect(result.pagination.total).toBe(1);
  });
  it("uses private profile trust and appeal routes", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { profileId: "profile", trust: { state: "new", tier: "new", score: null }, appeals: [], nextCursor: null } });
    await group07Service.trustProfile();
    await group07Service.trustAppeals();
    await group07Service.adminProfileAppeals("open");
    expect(api.get).toHaveBeenCalledWith("/trust/v1/profile/me", expect.objectContaining({ headers: expect.objectContaining({ "Cache-Control": "no-store" }) }));
    expect(api.get).toHaveBeenCalledWith("/trust/v1/profile/appeals", expect.anything());
    expect(api.get).toHaveBeenCalledWith("/trust/v1/admin/profile-appeals", expect.anything());
  });
  it("sends profile appeal decisions with the bound challenge", async () => {
    const body = { decision: "dismissed", expectedVersion: 0, reason: "Evidence reviewed" };
    vi.mocked(api.patch).mockResolvedValue({ data: { appeal: { state: "dismissed" } } });
    await group07Service.decideProfileAppeal("appeal-1", body, "challenge-1");
    expect(api.patch).toHaveBeenCalledWith("/trust/v1/admin/profile-appeals/appeal-1", body, { headers: { "X-Step-Up-Challenge": "challenge-1", "Cache-Control": "no-store" } });
  });
});
