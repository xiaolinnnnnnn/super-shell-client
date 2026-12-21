/** 极简订阅器：同一 key 可挂多个监听者，返回退订函数 */
export class EventBus<T> {
  private listeners = new Map<string, Set<(value: T) => void>>();

  on(key: string, listener: (value: T) => void): () => void {
    const set = this.listeners.get(key) ?? new Set();
    set.add(listener);
    this.listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(key);
    };
  }

  emit(key: string, value: T): void {
    const set = this.listeners.get(key);
    if (!set) return;
    for (const listener of [...set]) listener(value);
  }

  clear(key: string): void {
    this.listeners.delete(key);
  }
}
