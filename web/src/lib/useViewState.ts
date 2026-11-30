// Keeps the browse view's state in step with the address bar: read once on load, written on every change.
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { decodeViewState, encodeViewState, type ViewState } from "./viewState";

export function useViewState(): [ViewState, Dispatch<SetStateAction<ViewState>>] {
  const [state, setState] = useState(() => decodeViewState(window.location.search));
  useEffect(() => {
    const query = encodeViewState(state);
    try {
      window.history.replaceState(null, "", query === "" ? window.location.pathname : `?${query}`);
    } catch {
      // Browsers throw when this is called too often (Safari allows 100 calls in 10 s). The view is still right on
      // screen; only the address bar misses this one update, and the next change writes it again.
    }
  }, [state]);
  return [state, setState];
}
