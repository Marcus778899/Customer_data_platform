package com.cdp.landing;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

/**
 * 事件列的 event_id（landing.md §4「事件 ID」）：SHA-256(UTF-8(source_id + U+0000 + external_key)) 前 16 位元組，
 * 以大端序 128 位元整數編成 26 字 Crockford Base32（首字 0–7），與 HTTP 攝取共用去重。
 */
public final class EventIdDeriver {

    private static final String ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    private static final BigInteger MASK = BigInteger.valueOf(31);

    private EventIdDeriver() {}

    public static String derive(String sourceId, String externalKey) {
        byte[] digest;
        try {
            digest =
                    MessageDigest.getInstance("SHA-256")
                            .digest((sourceId + "\u0000" + externalKey).getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        BigInteger n = new BigInteger(1, Arrays.copyOf(digest, 16));
        char[] out = new char[26];
        for (int i = 25; i >= 0; i--) {
            out[i] = ALPHABET.charAt(n.and(MASK).intValue());
            n = n.shiftRight(5);
        }
        return new String(out);
    }
}
