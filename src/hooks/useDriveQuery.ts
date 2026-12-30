import { useEffect, useRef, useState } from "react";

interface QueryState<T> {
  key: string | null;
  data: T | null;
  error: string | null;
}

/**
 * Runs a request whenever `key` changes and drops answers that arrive too late.
 * A null key means there is nothing to ask. The key must name everything the request uses.
 * The previous answer stays available while the next one loads.
 */
export function useDriveQuery<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  delayMs = 0
) {
  const [state, setState] = useState<QueryState<T>>({ key: null, data: null, error: null });
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (key === null) {
      setState({ key: null, data: null, error: null });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadRef.current(controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) setState({ key, data, error: null });
        },
        (err: Error) => {
          if (!controller.signal.aborted) setState({ key, data: null, error: err.message });
        }
      );
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, delayMs]);

  return { data: state.data, error: state.error, loading: key !== null && state.key !== key };
}
