package com.cdp.user;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.query.Page;
import com.cdp.query.PageCursor;

/** auth.md §4.1 帳號稽核紀錄查詢；只讀。 */
@Service
public class UserAuditService {

    static final int DEFAULT_LIMIT = 20;
    static final int MAX_LIMIT = 100;
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9]{1,64}$");

    private final UserAuditStore store;

    public UserAuditService(UserAuditStore store) {
        this.store = store;
    }

    /** 篩選條件同時給 = 都要符合；查無（含不存在的 ID）回空頁，不是 404。 */
    @Transactional(readOnly = true)
    public Page<UserAuditEntry> list(String userId, String actorId, String cursor, Integer limit) {
        List<FieldError> errors = new ArrayList<>();
        if (userId != null && !ID.matcher(userId).matches()) {
            errors.add(new FieldError("user_id", "須為 1–64 個英數字元"));
        }
        if (actorId != null && !ID.matcher(actorId).matches()) {
            errors.add(new FieldError("actor_id", "須為 1–64 個英數字元"));
        }
        if (limit != null && (limit < 1 || limit > MAX_LIMIT)) {
            errors.add(new FieldError("limit", "須介於 1 到 100"));
        }
        PageCursor after = null;
        if (cursor != null) {
            try {
                after = PageCursor.decode(cursor);
            } catch (ApiException e) {
                errors.add(new FieldError("cursor", "游標格式錯誤"));
            }
        }
        if (!errors.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "請求參數不正確。", errors);
        }
        int size = limit == null ? DEFAULT_LIMIT : limit;
        List<UserAuditEntry> rows = store.list(userId, actorId, after, size + 1);
        if (rows.size() <= size) {
            return new Page<>(rows, null);
        }
        List<UserAuditEntry> items = new ArrayList<>(rows.subList(0, size));
        UserAuditEntry last = items.get(size - 1);
        return new Page<>(items, new PageCursor(last.at(), last.auditId()).encode());
    }
}
