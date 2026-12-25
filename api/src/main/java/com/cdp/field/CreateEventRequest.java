package com.cdp.field;

/** POST /api/v1/event-definitions。 */
public record CreateEventRequest(String eventName, String displayName, String description) {}
