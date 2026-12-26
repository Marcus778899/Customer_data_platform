package com.cdp.audience;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.cdp.journey.Caller;

import tools.jackson.databind.JsonNode;

/** journeys.md §4.3；角色由 SecurityConfig 控管（四個端點都只有 ADMIN，含管理金鑰）。 */
@RestController
@RequestMapping("/api/v1/entry-holds")
public class EntryHoldController {

    private final EntryHoldService service;

    public EntryHoldController(EntryHoldService service) {
        this.service = service;
    }

    @GetMapping
    public EntryHoldPage list(
            @RequestParam(required = false) String status,
            @RequestParam(name = "journey_id", required = false) String journeyId,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit) {
        return service.list(status, journeyId, cursor, limit);
    }

    @GetMapping("/{holdId}")
    public EntryHold get(@PathVariable String holdId) {
        return service.get(holdId);
    }

    @PostMapping("/{holdId}/release")
    public EntryHold release(
            @PathVariable String holdId, @RequestBody(required = false) JsonNode body, Authentication auth) {
        return service.release(holdId, body, Caller.of(auth).userId());
    }

    @PostMapping("/{holdId}/skip")
    public EntryHold skip(
            @PathVariable String holdId, @RequestBody(required = false) JsonNode body, Authentication auth) {
        return service.skip(holdId, body, Caller.of(auth).userId());
    }
}
