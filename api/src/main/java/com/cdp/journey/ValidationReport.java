package com.cdp.journey;

import java.util.ArrayList;
import java.util.List;

/** journeys.md §3 {@code ValidationReport}。 */
public record ValidationReport(boolean valid, List<Issue> errors, List<Issue> warnings) {

    /** 併入另一批錯誤。 */
    ValidationReport with(List<Issue> more) {
        if (more.isEmpty()) {
            return this;
        }
        List<Issue> all = new ArrayList<>(errors);
        all.addAll(more);
        return new ValidationReport(false, List.copyOf(all), warnings);
    }
}
