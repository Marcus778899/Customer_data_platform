package com.cdp.suppression;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.cdp.journey.Caller;
import com.cdp.query.Page;

import tools.jackson.databind.JsonNode;

/** suppression.md §4、§6；角色由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1/suppression-imports")
public class SuppressionImportController {

    private final SuppressionImportService service;

    public SuppressionImportController(SuppressionImportService service) {
        this.service = service;
    }

    @PostMapping("/preview")
    public SuppressionViews.ImportResult preview(@RequestBody JsonNode body) {
        return service.preview(body);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SuppressionViews.Imported create(@RequestBody JsonNode body, Authentication auth) {
        return service.create(body, Caller.of(auth).userId());
    }

    @GetMapping
    public Page<SuppressionViews.Import> list(
            @RequestParam(required = false) String cursor, @RequestParam(required = false) Integer limit) {
        return service.list(cursor, limit);
    }

    @PostMapping("/{importId}/lift")
    public SuppressionViews.ImportLifted lift(
            @PathVariable String importId, @RequestBody JsonNode body, Authentication auth) {
        return service.lift(importId, body, Caller.of(auth).userId());
    }
}
