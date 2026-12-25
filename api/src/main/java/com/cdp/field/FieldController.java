package com.cdp.field;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.cdp.journey.Caller;

import tools.jackson.databind.JsonNode;

/** fields.md §2；角色由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1")
public class FieldController {

    private final FieldService service;

    public FieldController(FieldService service) {
        this.service = service;
    }

    @GetMapping("/fields")
    public ListResponse<FieldView> fields(
            @RequestParam(required = false) String scope,
            @RequestParam(name = "event_name", required = false) String eventName,
            @RequestParam(required = false) String status,
            Authentication auth) {
        return new ListResponse<>(service.fields(scope, eventName, status, Caller.of(auth).admin()));
    }

    @PostMapping("/fields")
    @ResponseStatus(HttpStatus.CREATED)
    public FieldView create(@RequestBody CreateFieldRequest request, Authentication auth) {
        return service.createField(request, Caller.of(auth).userId());
    }

    @PatchMapping("/fields/{fieldId}")
    public FieldView update(@PathVariable String fieldId, @RequestBody JsonNode body, Authentication auth) {
        return service.updateField(fieldId, body, Caller.of(auth).userId());
    }

    @GetMapping("/fields/{fieldId}/values")
    public ValuesResponse values(@PathVariable String fieldId) {
        return service.values(fieldId);
    }

    @GetMapping("/event-definitions")
    public ListResponse<EventView> events(@RequestParam(required = false) String status, Authentication auth) {
        return new ListResponse<>(service.events(status, Caller.of(auth).admin()));
    }

    @PostMapping("/event-definitions")
    @ResponseStatus(HttpStatus.CREATED)
    public EventView createEvent(@RequestBody CreateEventRequest request, Authentication auth) {
        return service.createEvent(request, Caller.of(auth).userId());
    }

    @PatchMapping("/event-definitions/{eventName}")
    public EventView updateEvent(
            @PathVariable String eventName, @RequestBody JsonNode body, Authentication auth) {
        return service.updateEvent(eventName, body, Caller.of(auth).userId());
    }
}
