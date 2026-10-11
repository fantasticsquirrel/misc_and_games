package com.littlegamehub.nativelanprobe;

/** Coordinates cancellation without owning or logging the active transport. */
final class ConnectionGate {
    private boolean cancelled;
    private Object active;

    synchronized boolean register(Object candidate) {
        if (cancelled || active != null) return false;
        active = candidate;
        return true;
    }

    synchronized void clear(Object candidate) {
        if (active == candidate) active = null;
    }

    synchronized Object cancel() {
        cancelled = true;
        Object connection = active;
        active = null;
        return connection;
    }

    synchronized boolean isCancelled() {
        return cancelled;
    }
}
