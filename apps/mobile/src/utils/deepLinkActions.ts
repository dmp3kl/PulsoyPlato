type Listener = () => void;

let pendingMealLoggerRequest = false;
const listeners = new Set<Listener>();

export function triggerOpenMealLogger(): void {
  if (listeners.size === 0) {
    pendingMealLoggerRequest = true;
    return;
  }
  pendingMealLoggerRequest = false;
  listeners.forEach((fn) => fn());
}

export function subscribeOpenMealLogger(listener: Listener): () => void {
  listeners.add(listener);
  if (pendingMealLoggerRequest) {
    pendingMealLoggerRequest = false;
    setTimeout(() => listener(), 180);
  }
  return () => {
    listeners.delete(listener);
  };
}
