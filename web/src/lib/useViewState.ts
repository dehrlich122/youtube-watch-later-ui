// Keeps the browse view's state in step with the address bar: read once on load, written on every change.
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { decodeViewState, encodeViewState, type ViewState } from "./viewState";

export function useViewState(): [ViewState, Dispatch<SetStateAction<ViewState>>] {
  const [state, setState] = useState(() => decodeViewState(window.location.search));
  useEffect(() => {
    const query = encodeViewState(state);
    window.history.replaceState(null, "", query === "" ? window.location.pathname : `?${query}`);
  }, [state]);
  return [state, setState];
}
