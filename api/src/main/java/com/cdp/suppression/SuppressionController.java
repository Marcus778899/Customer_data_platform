package com.cdp.suppression;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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

/** suppression.md §3；角色由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1")
public class SuppressionController {

    private final SuppressionService service;

    public SuppressionController(SuppressionService service) {
        this.service = service;
    }

    @GetMapping("/profiles/{profileId}/suppression")
    public SuppressionViews.ProfileSuppression ofProfile(@PathVariable String profileId) {
        return service.ofProfile(profileId);
    }

    @GetMapping("/suppressions")
    public SuppressionViews.SuppressionPage list(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String source,
            @RequestParam(required = false) String matched,
            @RequestParam(name = "import_id", required = false) String importId,
            @RequestParam(name = "rule_id", required = false) String ruleId,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit) {
        return service.list(status, source, matched, importId, ruleId, q, cursor, limit);
    }

    @GetMapping("/suppressions/{suppressionId}")
    public SuppressionViews.Detail get(@PathVariable String suppressionId) {
        return service.get(suppressionId);
    }

    @PostMapping("/suppressions")
    public ResponseEntity<SuppressionViews.Suppression> mark(@RequestBody JsonNode body, Authentication auth) {
        SuppressionService.Marked marked = service.mark(body, Caller.of(auth).userId());
        return ResponseEntity.status(marked.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(marked.suppression());
    }

    @PostMapping("/suppressions/{suppressionId}/lift")
    public SuppressionViews.Lifted lift(
            @PathVariable String suppressionId, @RequestBody JsonNode body, Authentication auth) {
        return service.lift(suppressionId, body, Caller.of(auth).userId());
    }
}
