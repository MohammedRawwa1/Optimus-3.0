import { MimoEvent, EventType, AsyncCallback } from './types.js';
/**
 * Event Bus — Central pub/sub event system for MIMO 2.6
 * Adapted from ruflo-main/v3/shared/events architecture
 */
export declare class EventBus {
    private handlers;
    private wildcardHandlers;
    private history;
    private maxHistory;
    constructor(maxHistory?: number);
    /**
     * Subscribe to a specific event type
     */
    on(eventType: EventType, handler: AsyncCallback<MimoEvent>): () => void;
    /**
     * Subscribe to all events (wildcard)
     */
    onAny(handler: AsyncCallback<MimoEvent>): () => void;
    /**
     * Subscribe to an event once, then auto-unsubscribe
     */
    once(eventType: EventType, handler: AsyncCallback<MimoEvent>): void;
    /**
     * Emit an event to all subscribers
     */
    emit(event: MimoEvent): Promise<void>;
    /**
     * Remove all handlers for a specific event type
     */
    clear(eventType?: EventType): void;
    /**
     * Get event history
     */
    getHistory(eventType?: EventType): MimoEvent[];
    /**
     * Get the number of subscribers
     */
    getSubscriberCount(eventType?: EventType): number;
    /**
     * Create a typed event helper
     */
    static createEvent(type: EventType, source: string, data: Record<string, unknown>, correlationId?: string, severity?: 'info' | 'warn' | 'error' | 'debug'): MimoEvent;
}
/** Singleton event bus instance */
export declare const globalEventBus: EventBus;
//# sourceMappingURL=event-bus.d.ts.map