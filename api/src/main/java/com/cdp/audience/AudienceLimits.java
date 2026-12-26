package com.cdp.audience;

/**
 * audience.md §1、§5 的上限。深度與引用層數的算法：
 * 深度 = 由根起的群組層數（event_filter 的群組接在所屬行為條件的層數後面，葉節點不算）；
 * 引用層數 = 最長引用鏈的引用次數（不引用任何受眾 = 0）。
 */
final class AudienceLimits {

    static final int MAX_DEPTH = 5;
    static final int MAX_LEAVES = 50;
    static final int MAX_EXCLUSIONS = 20;
    static final int MAX_EXPANDED_LEAVES = 200;
    static final int MAX_REFERENCE_LEVELS = 5;

    private AudienceLimits() {}
}
