package com.cdp.journey;

/** journeys.md §4.4 {@code TransactionalNode}：給審核者看的一個交易通知節點。 */
public record TransactionalNode(
        String nodeId, String nodeName, String templateId, String channelId, Change change) {

    /** 跟送審當下最新版本的同一節點比。 */
    public enum Change {
        NEW,
        CHANGED,
        UNCHANGED
    }
}
