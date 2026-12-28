package com.cdp.suppression;

import java.util.ArrayList;
import java.util.List;

import com.cdp.common.web.ApiException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;

import tools.jackson.databind.JsonNode;

/** 封鎖名單各端點共用的邊界驗證；錯誤訊息一律不含輸入值。 */
final class SuppressionInputs {

    static final int MAX_TEXT = 200;
    static final int DEFAULT_LIMIT = 20;
    static final int MAX_LIMIT = 100;

    private SuppressionInputs() {}

    static ApiException invalid(String field, String message) {
        return new ApiException(
                ErrorCode.VALIDATION_FAILED, "請求內容不正確。", List.of(new FieldError(field, message)));
    }

    static void requireObject(JsonNode body) {
        if (body == null || !body.isObject()) {
            throw invalid("body", "須為 JSON 物件");
        }
    }

    static int length(String s) {
        return s.codePointCount(0, s.length());
    }

    static boolean hasNul(String s) {
        return s.indexOf((char) 0) >= 0;
    }

    /** 選填字串，缺或 null 回 null。 */
    static String optionalText(JsonNode body, String name) {
        JsonNode v = body.get(name);
        if (v == null || v.isNull()) {
            return null;
        }
        if (!v.isString() || length(v.asString()) > MAX_TEXT || hasNul(v.asString())) {
            throw invalid(name, "須為不超過 200 字的字串");
        }
        return v.asString();
    }

    /** 解除原因：去前後空白後 1–200 字。 */
    static String reason(JsonNode body) {
        requireObject(body);
        JsonNode v = body.get("reason");
        String s = v != null && v.isString() ? v.asString().strip() : "";
        if (s.isEmpty() || length(s) > MAX_TEXT || hasNul(s)) {
            throw invalid("reason", "必填，1 到 200 字");
        }
        return s;
    }

    static List<String> strings(JsonNode array, String name) {
        List<String> out = new ArrayList<>();
        for (JsonNode element : array) {
            if (!element.isString()) {
                throw invalid(name, "須為字串陣列");
            }
            out.add(element.asString());
        }
        return out;
    }

    static int limit(Integer limit) {
        int size = limit == null ? DEFAULT_LIMIT : limit;
        if (size < 1 || size > MAX_LIMIT) {
            throw invalid("limit", "須介於 1 到 100");
        }
        return size;
    }

    static <E extends Enum<E>> E parseEnum(Class<E> type, String value, String field) {
        for (E e : type.getEnumConstants()) {
            if (e.name().equals(value)) {
                return e;
            }
        }
        throw invalid(field, "須為 " + List.of(type.getEnumConstants()));
    }
}
