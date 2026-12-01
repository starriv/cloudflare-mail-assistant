import { describe, expect, it } from "vitest";
import { ApiError } from "./errors";
import { createQueryClient, MAX_QUERY_RETRIES } from "./query-client";

describe("createQueryClient", () => {
  it("retries 5xx/network errors up to MAX_QUERY_RETRIES and skips 4xx", () => {
    const retry = createQueryClient().getDefaultOptions().queries?.retry;
    expect(typeof retry).toBe("function");
    if (typeof retry !== "function") return;

    expect(retry(0, new ApiError("bad request", 400))).toBe(false);
    expect(retry(0, new ApiError("conflict", 409))).toBe(false);
    expect(retry(0, new ApiError("server error", 500))).toBe(true);
    expect(retry(MAX_QUERY_RETRIES - 1, new ApiError("network", 0))).toBe(true);
    expect(retry(MAX_QUERY_RETRIES, new ApiError("network", 0))).toBe(false);
  });
});
