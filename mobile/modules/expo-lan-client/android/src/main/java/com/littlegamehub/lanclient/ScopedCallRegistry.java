package com.littlegamehub.lanclient;

import java.util.HashMap;
import java.util.Map;

/** Bounded, request-ID-scoped ownership used directly by the Expo bridge. */
public final class ScopedCallRegistry {
  public interface CancelHandle { void cancel(); }

  public static final class State {
    private final long createdAtNanos;
    private boolean cancelled;
    private CancelHandle handle;

    private State(long createdAtNanos) { this.createdAtNanos = createdAtNanos; }
    public synchronized boolean isCancelled() { return cancelled; }
    public synchronized boolean attach(CancelHandle next) {
      if (cancelled) { next.cancel(); return false; }
      handle = next;
      return true;
    }
    public synchronized void cancel() {
      cancelled = true;
      if (handle != null) handle.cancel();
    }
  }

  private final Map<String, State> states = new HashMap<>();
  private final int maximum;
  private final long unattachedLifetimeNanos;

  public ScopedCallRegistry(int maximum, long unattachedLifetimeNanos) {
    if (maximum < 1 || unattachedLifetimeNanos < 1) throw new IllegalArgumentException("Invalid registry bounds");
    this.maximum = maximum;
    this.unattachedLifetimeNanos = unattachedLifetimeNanos;
  }

  public synchronized State begin(String requestId, long nowNanos) {
    for (Map.Entry<String, State> entry : new HashMap<>(states).entrySet()) {
      State state = entry.getValue();
      if (nowNanos - state.createdAtNanos > unattachedLifetimeNanos) {
        // Keep cancellation ownership until the state has observed cancellation. A call
        // attaching concurrently after expiry is cancelled by State.attach rather than
        // becoming an orphan after the map entry disappears.
        state.cancel();
        if (states.get(entry.getKey()) == state) states.remove(entry.getKey());
      }
    }
    if (states.size() >= maximum) throw new IllegalStateException("Too many active LAN requests");
    State state = new State(nowNanos);
    if (states.containsKey(requestId)) throw new IllegalStateException("Duplicate request identifier");
    states.put(requestId, state);
    return state;
  }

  public synchronized State require(String requestId) {
    State state = states.get(requestId);
    if (state == null) throw new IllegalStateException("Request was not registered");
    return state;
  }

  public synchronized void cancel(String requestId) { State state = states.get(requestId); if (state != null) state.cancel(); }
  public synchronized void finish(String requestId, State state) { if (states.get(requestId) == state) states.remove(requestId); }
  public synchronized void cancelAll() { for (State state : states.values()) state.cancel(); states.clear(); }
  public synchronized int size() { return states.size(); }
}
