import { API_ERROR_CODES, API_ERROR_STATUS, type ApiError } from "shared";
import { describe, expect, it } from "vitest";
import { errorResponse, jsonResponse, NotBuiltError, notBuilt } from "./errors";

describe("errorResponse", () => {
  it.each(API_ERROR_CODES)("answers %s with its status and an ApiError body as JSON", async (code) => {
    const response = errorResponse(code);
    expect(response.status).toBe(API_ERROR_STATUS[code]);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    const body = (await response.json()) as ApiError;
    expect(body.code).toBe(code);
    expect(body.message.length).toBeGreaterThan(0);
    expect(Object.keys(body)).toEqual(["code", "message"]);
  });

  it("uses the message it is given, in place of the default", async () => {
    const body = (await errorResponse("not-allowed", "This site may not use this server.").json()) as ApiError;
    expect(body.message).toBe("This site may not use this server.");
  });

  it("carries reasons for invalid-request only when they are given", async () => {
    const without = (await errorResponse("invalid-request").json()) as ApiError;
    expect(without).not.toHaveProperty("reasons");
    const withReasons = (await errorResponse("invalid-request", undefined, ["via: not tab", "payload: empty"]).json()) as ApiError;
    expect(withReasons.reasons).toEqual(["via: not tab", "payload: empty"]);
    const empty = (await errorResponse("invalid-request", undefined, []).json()) as ApiError;
    expect(empty.reasons).toEqual([]);
  });

  it.each(API_ERROR_CODES.filter((code) => code !== "invalid-request"))("drops reasons for %s", async (code) => {
    const body = (await errorResponse(code, undefined, ["a reason"]).json()) as ApiError;
    expect(body).not.toHaveProperty("reasons");
  });
});

describe("jsonResponse", () => {
  it("answers 200 with the body as JSON", async () => {
    const response = jsonResponse({ ok: true });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("notBuilt and NotBuiltError", () => {
  it("answers internal, naming the package", async () => {
    const response = notBuilt("M3-9");
    expect(response.status).toBe(API_ERROR_STATUS.internal);
    expect(((await response.json()) as ApiError).message).toContain("M3-9");
  });

  it("is an Error that names its package", () => {
    const error = new NotBuiltError("M3-9");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("NotBuiltError");
    expect(error.message).toContain("M3-9");
  });
});
