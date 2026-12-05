import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useViewState } from "./useViewState";
import { DEFAULT_VIEW_STATE } from "./viewState";

afterEach(() => window.history.replaceState(null, "", "/"));

describe("useViewState", () => {
  it("starts from the query string in the address bar", () => {
    window.history.replaceState(null, "", "/?sort=longest&q=moon");
    const { result } = renderHook(() => useViewState());
    expect(result.current[0].sort).toBe("longest");
    expect(result.current[0].search).toBe("moon");
  });

  it("writes every change to the address bar, and the default leaves the bare path", () => {
    const { result } = renderHook(() => useViewState());
    expect(window.location.search).toBe("");
    act(() => result.current[1]((state) => ({ ...state, group: "channel" })));
    expect(window.location.search).toBe("?group=channel");
    act(() => result.current[1](DEFAULT_VIEW_STATE));
    expect(window.location.search).toBe("");
  });

  it("keeps the hash when it writes the query, with and without a query", () => {
    window.history.replaceState(null, "", "/#import");
    const { result } = renderHook(() => useViewState());
    expect(window.location.hash).toBe("#import");
    act(() => result.current[1]((state) => ({ ...state, group: "channel" })));
    expect(window.location.search).toBe("?group=channel");
    expect(window.location.hash).toBe("#import");
    act(() => result.current[1](DEFAULT_VIEW_STATE));
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("#import");
  });
});
