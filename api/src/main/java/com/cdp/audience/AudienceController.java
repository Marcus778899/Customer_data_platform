package com.cdp.audience;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.cdp.journey.Caller;
import com.cdp.query.Page;

import tools.jackson.databind.JsonNode;

/** audience.md §2；角色由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1/audiences")
public class AudienceController {

    private final AudienceService service;

    public AudienceController(AudienceService service) {
        this.service = service;
    }

    @GetMapping
    public Page<AudienceViews.Summary> list(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit) {
        return service.list(q, cursor, limit);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AudienceViews.Detail create(@RequestBody JsonNode body, Authentication auth) {
        return service.create(body, Caller.of(auth));
    }

    @PostMapping("/estimate")
    public AudienceViews.Estimate estimateDraft(@RequestBody JsonNode body, Authentication auth) {
        return service.estimateDraft(body, Caller.of(auth));
    }

    @PostMapping("/sample")
    public AudienceViews.Sample sampleDraft(@RequestBody JsonNode body, Authentication auth) {
        return service.sampleDraft(body, Caller.of(auth));
    }

    @GetMapping("/{segmentId}")
    public AudienceViews.Detail get(@PathVariable String segmentId) {
        return service.get(segmentId);
    }

    @GetMapping("/{segmentId}/versions/{version}")
    public AudienceViews.Version version(@PathVariable String segmentId, @PathVariable int version) {
        return service.version(segmentId, version);
    }

    @PutMapping("/{segmentId}")
    public AudienceViews.Detail update(
            @PathVariable String segmentId, @RequestBody JsonNode body, Authentication auth) {
        return service.update(segmentId, body, Caller.of(auth));
    }

    @DeleteMapping("/{segmentId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String segmentId, Authentication auth) {
        service.delete(segmentId, Caller.of(auth));
    }

    @GetMapping("/{segmentId}/estimate")
    public AudienceViews.Estimate estimate(@PathVariable String segmentId) {
        return service.estimate(segmentId);
    }

    @GetMapping("/{segmentId}/sample")
    public AudienceViews.Sample sample(@PathVariable String segmentId) {
        return service.sample(segmentId);
    }
}
