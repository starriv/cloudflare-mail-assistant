import { describe, expect, it } from "vitest";
import {
  ApiError,
  extractErrorMessage,
  isConflictError,
  isRetryableApiError,
  isValidationError,
  statusToErrorCode,
} from "./errors";

describe("statusToErrorCode", () => {
  it("maps statuses to error codes", () => {
    expect(statusToErrorCode(0)).toBe("network");
    expect(statusToErrorCode(401)).toBe("auth");
    expect(statusToErrorCode(403)).toBe("auth");
    expect(statusToErrorCode(409)).toBe("conflict");
    expect(statusToErrorCode(422)).toBe("validation");
    expect(statusToErrorCode(408)).toBe("http");
    expect(statusToErrorCode(500)).toBe("http");
  });
});

describe("isRetryableApiError", () => {
  it("retries network failures, 5xx and non-ApiError, but not 4xx", () => {
    expect(isRetryableApiError(new ApiError("offline", 0))).toBe(true);
    expect(isRetryableApiError(new ApiError("boom", 503))).toBe(true);
    expect(isRetryableApiError(new TypeError("x"))).toBe(true);
    expect(isRetryableApiError(new ApiError("bad", 400))).toBe(false);
    expect(isRetryableApiError(new ApiError("timeout", 408))).toBe(false);
    expect(isRetryableApiError(new ApiError("conflict", 409))).toBe(false);
  });
});

describe("typed error guards", () => {
  it("accepts well-formed or empty bodies", () => {
    const latest = { version: 2, updatedAt: "2026-01-01T00:00:00Z", updatedBy: "a@b.com" };
    expect(isConflictError(new ApiError("c", 409, "conflict", { error: "c", latest }))).toBe(true);
    expect(isConflictError(new ApiError("c", 409, "conflict", { error: "c", latest: null }))).toBe(
      true,
    );
    expect(isConflictError(new ApiError("c", 409))).toBe(true);
    expect(
      isValidationError(new ApiError("v", 422, "validation", { error: "v", issues: [] })),
    ).toBe(true);
    expect(isValidationError(new ApiError("v", 422))).toBe(true);
  });

  it("rejects mismatched status or malformed bodies", () => {
    expect(isConflictError(new ApiError("x", 422))).toBe(false);
    expect(isConflictError(new ApiError("c", 409, "conflict", "oops"))).toBe(false);
    expect(isConflictError(new ApiError("c", 409, "conflict", { latest: 1 }))).toBe(false);
    expect(isValidationError(new ApiError("v", 422, "validation", { issues: "x" }))).toBe(false);
    expect(isValidationError(new Error("plain"))).toBe(false);
  });
});

describe("extractErrorMessage", () => {
  it("uses non-empty body.error and falls back to the status", () => {
    expect(extractErrorMessage({ error: "denied" }, 400)).toBe("denied");
    expect(extractErrorMessage({ error: "" }, 400)).toBe("请求失败（400）");
    expect(extractErrorMessage(null, 502)).toBe("请求失败（502）");
    expect(extractErrorMessage("text", 500)).toBe("请求失败（500）");
  });
});
