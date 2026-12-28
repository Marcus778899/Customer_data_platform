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

import tools.jackson.databind.JsonNode;

/** suppression.md §5、§6；只有 ADMIN 能寫入（SecurityConfig）。 */
@RestController
@RequestMapping("/api/v1/suppression-rules")
public class SuppressionRuleController {

    private final SuppressionRuleService service;

    public SuppressionRuleController(SuppressionRuleService service) {
        this.service = service;
    }

    @GetMapping
    public SuppressionViews.RuleList list(@RequestParam(required = false) String status) {
        return service.list(status);
    }

    @PostMapping("/preview")
    public SuppressionViews.RulePreview preview(@RequestBody JsonNode body) {
        return service.preview(body);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SuppressionViews.Rule create(@RequestBody JsonNode body, Authentication auth) {
        return service.create(body, Caller.of(auth).userId());
    }

    @PostMapping("/{ruleId}/remove")
    public SuppressionViews.Rule remove(@PathVariable String ruleId, Authentication auth) {
        return service.remove(ruleId, Caller.of(auth).userId());
    }

    @PostMapping("/{ruleId}/lift")
    public SuppressionViews.RuleLifted lift(
            @PathVariable String ruleId, @RequestBody JsonNode body, Authentication auth) {
        return service.lift(ruleId, body, Caller.of(auth).userId());
    }
}
