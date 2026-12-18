package com.cdp.user;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.cdp.query.Page;

/** auth.md §4.1；角色（ADMIN，含管理金鑰）由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1/user-audit")
public class UserAuditController {

    private final UserAuditService service;

    public UserAuditController(UserAuditService service) {
        this.service = service;
    }

    @GetMapping
    public Page<UserAuditEntry> list(
            @RequestParam(name = "user_id", required = false) String userId,
            @RequestParam(name = "actor_id", required = false) String actorId,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit) {
        return service.list(userId, actorId, cursor, limit);
    }
}
