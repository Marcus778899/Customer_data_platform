package com.cdp.landing;

/** landing.md §3 的 {@code status}；PENDING 以外都是終態。 */
public enum LandingStatus {
    PENDING,
    APPLIED,
    DUPLICATE,
    REJECTED,
    CONFLICT
}
