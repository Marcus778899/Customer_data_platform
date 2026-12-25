package com.cdp.landing;

import com.cdp.profile.IdentifierType;

/** 已正規化的識別碼（{@link com.cdp.profile.IdentifierNormalizer}）；用來向核心認人。 */
public record LandingIdentifier(IdentifierType type, String value) {}
