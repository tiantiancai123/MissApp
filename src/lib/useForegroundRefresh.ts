import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { createPollingTask } from "./polling";
export function useForegroundRefresh(
  task: () => Promise<void>,
  interval: number,
  enabled = true,
) {
  const taskRef = useRef(task);
  taskRef.current = task;
  const controller = useRef<ReturnType<typeof createPollingTask> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const worker = createPollingTask(() => taskRef.current(), interval);
    controller.current = worker;
    worker.setActive(AppState.currentState === "active");
    const sub = AppState.addEventListener("change", (state) =>
      worker.setActive(state === "active"),
    );
    return () => {
      sub.remove();
      worker.dispose();
      controller.current = null;
    };
  }, [interval, enabled]);
  return useCallback(
    () => controller.current?.refresh() || Promise.resolve(),
    [],
  );
}
