/**
 * Event Bus — Central pub/sub event system for MIMO 2.5
 * Adapted from ruflo-main/v3/shared/events architecture
 */
export class EventBus {
    handlers = new Map();
    wildcardHandlers = new Set();
    history = [];
    maxHistory;
    constructor(maxHistory = 1000) {
        this.maxHistory = maxHistory;
    }
    /**
     * Subscribe to a specific event type
     */
    on(eventType, handler) {
        if (!this.handlers.has(eventType)) {
            this.handlers.set(eventType, new Set());
        }
        this.handlers.get(eventType).add(handler);
        // Return unsubscribe function
        return () => {
            this.handlers.get(eventType)?.delete(handler);
        };
    }
    /**
     * Subscribe to all events (wildcard)
     */
    onAny(handler) {
        this.wildcardHandlers.add(handler);
        return () => {
            this.wildcardHandlers.delete(handler);
        };
    }
    /**
     * Subscribe to an event once, then auto-unsubscribe
     */
    once(eventType, handler) {
        const wrappedHandler = async (event) => {
            await handler(event);
            this.handlers.get(eventType)?.delete(wrappedHandler);
        };
        this.on(eventType, wrappedHandler);
    }
    /**
     * Emit an event to all subscribers
     */
    async emit(event) {
        // Store in history
        this.history.push(event);
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        }
        // Notify specific handlers
        const typeHandlers = this.handlers.get(event.type);
        if (typeHandlers) {
            const promises = Array.from(typeHandlers).map((h) => {
                try {
                    return Promise.resolve(h(event));
                }
                catch (err) {
                    console.error(`[EventBus] Error in handler for ${event.type}:`, err);
                    return Promise.resolve();
                }
            });
            await Promise.all(promises);
        }
        // Notify wildcard handlers
        if (this.wildcardHandlers.size > 0) {
            const promises = Array.from(this.wildcardHandlers).map((h) => {
                try {
                    return Promise.resolve(h(event));
                }
                catch (err) {
                    console.error(`[EventBus] Error in wildcard handler:`, err);
                    return Promise.resolve();
                }
            });
            await Promise.all(promises);
        }
    }
    /**
     * Remove all handlers for a specific event type
     */
    clear(eventType) {
        if (eventType) {
            this.handlers.delete(eventType);
        }
        else {
            this.handlers.clear();
            this.wildcardHandlers.clear();
        }
    }
    /**
     * Get event history
     */
    getHistory(eventType) {
        if (eventType) {
            return this.history.filter((e) => e.type === eventType);
        }
        return [...this.history];
    }
    /**
     * Get the number of subscribers
     */
    getSubscriberCount(eventType) {
        if (eventType) {
            return this.handlers.get(eventType)?.size ?? 0;
        }
        let count = this.wildcardHandlers.size;
        for (const handlers of this.handlers.values()) {
            count += handlers.size;
        }
        return count;
    }
    /**
     * Create a typed event helper
     */
    static createEvent(type, source, data, correlationId, severity) {
        return {
            id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            type,
            source,
            data,
            timestamp: new Date().toISOString(),
            correlationId,
            severity,
        };
    }
}
/** Singleton event bus instance */
export const globalEventBus = new EventBus();
//# sourceMappingURL=event-bus.js.map