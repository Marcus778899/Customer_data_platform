package com.cdp.acceptance.audiencecoreapi;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** audience.md §3.1、§4：時間條件邊界。現在 = 2026-06-15T17:30:00Z = 台北 6/16 01:30。 */
class TimeSemanticsAcceptanceTest extends AudienceBase {

    private static final Duration SECOND = Duration.ofSeconds(1);

    private void check(Map<String, Object> leaf, String... expected) throws Exception {
        assertMembers(leaf.toString(), def(leaf), expected);
    }

    private String signedUp(Instant at) throws Exception {
        return person("signup_at", at.toString());
    }

    @Test
    void datetimeRelativeBoundaries() throws Exception {
        Instant p90 = daysAgo(90);
        String older = signedUp(p90.minus(SECOND));
        String edge = signedUp(p90);
        String inside = signedUp(p90.plus(SECOND));
        String now = signedUp(NOW);
        String future = signedUp(NOW.plus(SECOND));
        String futureEdge = signedUp(NOW.plus(Duration.ofDays(7)));
        String beyond = signedUp(NOW.plus(Duration.ofDays(7)).plus(SECOND));
        String missing = person();

        check(attr("signup_at", "WITHIN_LAST", "P90D"), edge, inside, now);
        check(attr("signup_at", "WITHIN_LAST", "PT2160H"), edge, inside, now);
        check(attr("signup_at", "MORE_THAN_AGO", "P90D"), older);
        check(attr("signup_at", "WITHIN_NEXT", "P7D"), now, future, futureEdge);
        check(attr("signup_at", "IS_NULL"), missing);
        assertMembers("not within", def(not(attr("signup_at", "WITHIN_LAST", "P90D"))),
                older, future, futureEdge, beyond, missing);
    }

    @Test
    void datetimeAbsoluteOperatorsCompareInstants() throws Exception {
        // 三個都是同一個時刻附近，寫法的時區不同
        String early = person("signup_at", "2026-06-10T07:59:59+08:00");
        String exact = person("signup_at", "2026-06-10T00:00:00Z");
        String late = person("signup_at", "2026-06-09T19:00:01-05:00");

        check(attr("signup_at", "BEFORE", "2026-06-10T08:00:00+08:00"), early);
        check(attr("signup_at", "AFTER", "2026-06-10T08:00:00+08:00"), late);
        check(attr("signup_at", "BETWEEN", List.of("2026-06-09T23:59:59Z", "2026-06-10T00:00:00Z")), early, exact);
    }

    @Test
    void dateUsesPlatformTimeZoneToday() throws Exception {
        String d0608 = person("birthday", "2026-06-08");
        String d0609 = person("birthday", "2026-06-09");
        String d0615 = person("birthday", "2026-06-15");
        String d0616 = person("birthday", "2026-06-16");
        String d0623 = person("birthday", "2026-06-23");
        String d0624 = person("birthday", "2026-06-24");

        check(attr("birthday", "WITHIN_LAST", "P7D"), d0609, d0615, d0616);
        check(attr("birthday", "MORE_THAN_AGO", "P7D"), d0608);
        check(attr("birthday", "WITHIN_NEXT", "P7D"), d0616, d0623);
        check(attr("birthday", "BEFORE", "2026-06-16"), d0608, d0609, d0615);
        check(attr("birthday", "AFTER", "2026-06-16"), d0623, d0624);
        check(attr("birthday", "BETWEEN", List.of("2026-06-09", "2026-06-16")), d0609, d0615, d0616);
    }

    @Test
    void anniversaryIgnoresYear() throws Exception {
        String yesterday = person("birthday", "1990-06-15");
        String today = person("birthday", "1990-06-16");
        String day7 = person("birthday", "2001-06-23");
        String day8 = person("birthday", "1985-06-24");

        check(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P7D"), today, day7);
        check(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P366D"), yesterday, today, day7, day8);
    }

    @Test
    void anniversaryCrossesNewYear() throws Exception {
        clock.set(Instant.parse("2026-12-28T04:00:00Z"));
        String january = person("birthday", "1990-01-02");
        String later = person("birthday", "1990-01-20");

        check(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P7D"), january);
    }

    @Test
    void leapDayBirthdayFallsOnFeb28InCommonYears() throws Exception {
        clock.set(Instant.parse("2027-02-25T04:00:00Z"));
        String leap = person("birthday", "1992-02-29");

        check(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P3D"), leap);
        check(attr("birthday", "ANNIVERSARY_WITHIN_NEXT", "P2D"));
    }

    @Test
    void behaviorRelativeWindowIncludesBothEnds() throws Exception {
        String start = person();
        order(start, 1, daysAgo(30));
        String end = person();
        order(end, 1, NOW);
        String before = person();
        order(before, 1, daysAgo(30).minus(SECOND));
        String future = person();
        order(future, 1, NOW.plus(SECOND));

        check(with(behavior("order_completed", "ANY"), "time_window", relative("P30D")), start, end);
        check(behavior("order_completed", "ANY"), start, end, before);
        check(with(behavior("order_completed", "ANY"), "time_window", null), start, end, before);
    }

    @Test
    void absoluteWindowIsHalfOpen() throws Exception {
        String atFrom = person();
        order(atFrom, 1, Instant.parse("2026-02-28T16:00:00Z"));
        String beforeTo = person();
        order(beforeTo, 1, Instant.parse("2026-03-31T15:59:59Z"));
        String atTo = person();
        order(atTo, 1, Instant.parse("2026-03-31T16:00:00Z"));
        String beforeFrom = person();
        order(beforeFrom, 1, Instant.parse("2026-02-28T15:59:59Z"));

        check(behavior("order_completed", "ANY", "time_window",
                        obj("kind", "ABSOLUTE", "from", "2026-03-01T00:00:00+08:00", "to", "2026-04-01T00:00:00+08:00")),
                atFrom, beforeTo);
    }

    @Test
    void profileRelativeWindow() throws Exception {
        // DATE 錨點 = 台北 6/1 00:00 = 5/31T16:00Z
        Instant anchor = Instant.parse("2026-05-31T16:00:00Z");
        Instant plus7 = anchor.plus(Duration.ofDays(7));
        Instant minus7 = anchor.minus(Duration.ofDays(7));

        String atAnchor = person("birthday", "2026-06-01");
        order(atAnchor, 1, anchor);
        String lastSecond = person("birthday", "2026-06-01");
        order(lastSecond, 1, plus7.minus(SECOND));
        String atPlus7 = person("birthday", "2026-06-01");
        order(atPlus7, 1, plus7);
        String atMinus7 = person("birthday", "2026-06-01");
        order(atMinus7, 1, minus7);
        String justBefore = person("birthday", "2026-06-01");
        order(justBefore, 1, anchor.minus(SECOND));
        String noEvent = person("birthday", "2026-06-01");
        String noAnchor = person();
        order(noAnchor, 1, anchor);
        String badAnchor = person("birthday", "someday");

        Map<String, Object> after =
                obj("kind", "PROFILE_RELATIVE", "anchor_field", "birthday", "offset", "P7D", "direction", "AFTER");
        Map<String, Object> before = with(after, "direction", "BEFORE");

        check(behavior("order_completed", "ANY", "time_window", after), atAnchor, lastSecond);
        check(behavior("order_completed", "ANY", "time_window", before), atMinus7, justBefore);
        // 錨點缺值或壞值 → 整個條件不成立，NEVER 也是
        check(behavior("order_completed", "NEVER", "time_window", after), atPlus7, atMinus7, justBefore, noEvent);
    }

    @Test
    void profileRelativeWithDatetimeAnchor() throws Exception {
        Instant anchor = Instant.parse("2026-05-01T03:00:00Z");
        String inside = person("signup_at", anchor.toString());
        order(inside, 1, anchor.plus(Duration.ofHours(23)));
        String outside = person("signup_at", anchor.toString());
        order(outside, 1, anchor.plus(Duration.ofHours(24)));

        check(behavior("order_completed", "ANY", "time_window",
                        obj("kind", "PROFILE_RELATIVE", "anchor_field", "signup_at", "offset", "PT24H",
                                "direction", "AFTER")),
                inside);
    }

    @Test
    void lastAndFirstOccurred() throws Exception {
        String oldAndNew = person();
        order(oldAndNew, 1, daysAgo(400));
        order(oldAndNew, 1, daysAgo(1));
        String oldOnly = person();
        order(oldOnly, 1, daysAgo(400));
        String exact = person();
        order(exact, 1, daysAgo(90));
        String never = person();

        check(behavior("order_completed", "LAST_OCCURRED", "operator", "MORE_THAN_AGO", "value", "P90D"), oldOnly);
        check(behavior("order_completed", "LAST_OCCURRED", "operator", "WITHIN_LAST", "value", "P90D"),
                oldAndNew, exact);
        check(behavior("order_completed", "FIRST_OCCURRED", "operator", "MORE_THAN_AGO", "value", "P90D"),
                oldAndNew, oldOnly);
        check(behavior("order_completed", "FIRST_OCCURRED", "operator", "WITHIN_LAST", "value", "P90D"), exact);
        assertMembers("never or long ago",
                def(or(behavior("order_completed", "NEVER"),
                        behavior("order_completed", "LAST_OCCURRED", "operator", "MORE_THAN_AGO", "value", "P90D"))),
                oldOnly, never);
    }
}
