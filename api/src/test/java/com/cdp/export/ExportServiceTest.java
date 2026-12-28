package com.cdp.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;

import com.cdp.audience.AudienceQueries;
import com.cdp.audience.AudienceStore;
import com.cdp.audience.AudienceVersions;
import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.DownloadAbortedException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.field.DataType;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.journey.Caller;

import tools.jackson.databind.json.JsonMapper;

class ExportServiceTest {

    private static final Instant NOW = Instant.parse("2026-06-15T00:00:00Z");

    private final ExportStore store = mock(ExportStore.class);
    private final AudienceStore audiences = mock(AudienceStore.class);
    private final AudienceVersions versions = mock(AudienceVersions.class);
    private final FieldStore fields = mock(FieldStore.class);
    private final IdGenerator ids = () -> "NEWID";
    private final ExportService service = new ExportService(
            store, audiences, versions, mock(AudienceQueries.class), fields, ids, Clock.fixed(NOW, ZoneOffset.UTC),
            mock(PlatformTransactionManager.class));

    private static ExportStore.Record ready(int exported, Instant csvExpires, Instant expires) {
        return new ExportStore.Record(
                "E1", "S1", "受眾", 1, Map.of(),
                List.of(
                        new ExportColumn("IDENTIFIER", "EMAIL", "Email", null, null, null),
                        new ExportColumn("ATTRIBUTE", "tags", "=標籤", "F1", "ARRAY", "PUBLIC")),
                ExportStatus.READY, null, 1,
                new ExportViews.Counts(exported, 0, 0, exported, 0, List.of()),
                null, NOW, NOW, csvExpires, expires, null);
    }

    private static ExportStore.SnapshotRow row(int no, boolean suppressed) {
        return new ExportStore.SnapshotRow(
                no, suppressed, java.util.Arrays.asList("u" + no + "@x.com", "[\"a\", \"b\"]"), List.of(false, true));
    }

    private String write(ExportStore.Record record) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        service.writeCsv(record, out);
        return out.toString(StandardCharsets.UTF_8);
    }

    @Test
    void writesAllPages_skipsSuppressed_andStopsAtTheSnapshotCount() throws IOException {
        ExportStore.Record record = ready(3, NOW.plusSeconds(1), NOW.plusSeconds(2));
        when(store.page(eq("E1"), any(), eq(0), anyInt())).thenReturn(List.of(row(1, false), row(2, true)));
        when(store.page(eq("E1"), any(), eq(2), anyInt())).thenReturn(List.of(row(3, false)));

        assertThat(write(record))
                .isEqualTo("\uFEFF\"Email\",\"'=標籤\"\r\n"
                        + "\"u1@x.com\",\"[\"\"a\"\",\"\"b\"\"]\"\r\n"
                        + "\"u3@x.com\",\"[\"\"a\"\",\"\"b\"\"]\"\r\n");
        verify(store, never()).page(eq("E1"), any(), eq(3), anyInt());
    }

    @Test
    void abortsWhenRowsAreMissingOrExpired() {
        when(store.page(eq("E1"), any(), eq(0), anyInt())).thenReturn(List.of(row(1, false)));
        when(store.page(eq("E1"), any(), eq(1), anyInt())).thenReturn(List.of());
        assertThatThrownBy(() -> write(ready(2, NOW.plusSeconds(1), NOW.plusSeconds(2))))
                .isInstanceOf(DownloadAbortedException.class)
                .hasMessageContaining("mismatch");
        assertThatThrownBy(() -> write(ready(2, NOW, NOW)))
                .isInstanceOf(DownloadAbortedException.class)
                .hasMessageContaining("expired");
    }

    @Test
    void downloadIsRefusedAtTheCsvDeadline_andNotRecorded() {
        when(store.find("E1")).thenReturn(Optional.of(ready(1, NOW, NOW.plusSeconds(5))));
        assertThatThrownBy(() -> service.startDownload("E1", new Caller("U1", true)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code())
                        .isEqualTo(ErrorCode.EXPORT_CSV_EXPIRED));
        verify(store, never()).insertDownload(any(), any(), any(), any());
    }

    @Test
    void databaseErrorsDoNotCarryTheirMessageOut() {
        when(store.find("E1")).thenReturn(Optional.of(ready(1, NOW.plusSeconds(1), NOW.plusSeconds(2))));
        org.mockito.Mockito.doThrow(new DataIntegrityViolationException("secret-value"))
                .when(store)
                .insertDownload(any(), any(), any(), any());
        assertThatThrownBy(() -> service.startDownload("E1", new Caller("U1", true)))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.INTERNAL_ERROR);
                    assertThat(e.getMessage()).doesNotContain("secret");
                    assertThat(e.getCause()).isNull();
                });
    }

    private void createFails(String attributes, String path) {
        String body = "{\"segment_id\":\"S1\",\"segment_version\":1,\"identifiers\":[\"EMAIL\"],\"attributes\":"
                + attributes + "}";
        assertThatThrownBy(() -> service.create(new JsonMapper().readTree(body), new Caller("U1", true)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.errors())
                        .extracting(x -> ((FieldError) x).field())
                        .containsExactly(path));
    }

    @Test
    void createRejectsUnknownRestrictedAndDuplicateAttributes() {
        when(fields.findById("F1")).thenReturn(Optional.of(new FieldDefinition(
                "F1", FieldScope.PROFILE, null, "pid", "身分證字號", DataType.STRING, Sensitivity.RESTRICTED, null, null,
                DefinitionStatus.ACTIVE, false, null, null, null, null)));
        createFails("[\"F1\"]", "attributes[0]");
        createFails("[\"F2\"]", "attributes[0]");
        createFails("\"F1\"", "attributes");
        verify(store, never()).insert(any());
    }

    private static final ExportStore.Account AGENCY = new ExportStore.Account("agency_a", 42L, true);

    private void locked(ExportStore.Record record) {
        when(store.find("E1")).thenReturn(Optional.of(record));
        when(store.lockExport("E1")).thenReturn(Optional.of(record));
    }

    private void shareFails(ErrorCode code) {
        assertThatThrownBy(() -> service.share("E1", "agency_a", new Caller("U1", true)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
        verify(store, never()).share(any(), any(), any(), any());
    }

    @Test
    void share_checksExpiryBeforeTheAccount_andRefusesRevokedOnes() {
        shareFails(ErrorCode.EXPORT_NOT_FOUND);
        locked(ready(1, NOW, NOW));
        shareFails(ErrorCode.EXPORT_EXPIRED);
        locked(ready(1, NOW, NOW.plusSeconds(1)));
        shareFails(ErrorCode.OUTBOUND_READER_NOT_FOUND);
        when(store.account("agency_a")).thenReturn(Optional.of(new ExportStore.Account("agency_a", 42L, false)));
        shareFails(ErrorCode.OUTBOUND_READER_REVOKED);
    }

    @Test
    void share_recordsOnlyARealChange() {
        locked(ready(1, NOW, NOW.plusSeconds(1)));
        when(store.account("agency_a")).thenReturn(Optional.of(AGENCY));
        service.share("E1", "agency_a", new Caller("U1", true));
        verify(store, never()).insertReaderEvent(any(), any(), any(), any(), any(), any());

        when(store.share("E1", AGENCY, "U1", NOW)).thenReturn(true);
        service.share("E1", "agency_a", new Caller("U1", true));
        verify(store).insertReaderEvent("NEWID", "E1", "U1", NOW, "SHARED", "agency_a");
    }

    @Test
    void unshare_leavesExpiredExportsAlone_andReadersAreHidden() {
        when(store.readers(List.of("E1")))
                .thenReturn(Map.of("E1", List.of(new ExportViews.Reader("agency_a", "ACTIVE", null, NOW))));
        locked(ready(1, NOW, NOW));
        assertThat(service.unshare("E1", "agency_a", new Caller("U1", true)).readers()).isEmpty();
        verify(store, never()).unshare(any(), any());

        locked(ready(1, NOW, NOW.plusSeconds(1)));
        when(store.unshare("E1", "agency_a")).thenReturn(true);
        assertThat(service.unshare("E1", "agency_a", new Caller("U1", true)).readers()).hasSize(1);
        verify(store).insertReaderEvent("NEWID", "E1", "U1", NOW, "UNSHARED", "agency_a");
    }

    private static ExportStore.Record unfinished(ExportStatus status) {
        return new ExportStore.Record(
                "E1", "S1", "受眾", 1, Map.of(), List.of(), status, null, 0, null, null, NOW, null, null, null, null);
    }

    @Test
    void unfinishedExports_answerWithoutLockingTheRow() {
        for (ExportStatus status : List.of(ExportStatus.PREPARING, ExportStatus.FAILED)) {
            when(store.find("E1")).thenReturn(Optional.of(unfinished(status)));
            shareFails(ErrorCode.EXPORT_NOT_READY);
            assertThat(service.unshare("E1", "agency_a", new Caller("U1", true)).status())
                    .isEqualTo(status);
        }
        verify(store, never()).lockExport(any());
        verify(store, never()).unshare(any(), any());
    }

    @Test
    void share_rechecksTheLockedRow() {
        when(store.find("E1")).thenReturn(Optional.of(ready(1, NOW, NOW.plusSeconds(1))));
        shareFails(ErrorCode.EXPORT_NOT_FOUND);
        when(store.lockExport("E1")).thenReturn(Optional.of(ready(1, NOW, NOW)));
        shareFails(ErrorCode.EXPORT_EXPIRED);
    }

    @Test
    void outboundReaders_mapLoginToStatus() {
        when(store.accounts()).thenReturn(List.of(AGENCY, new ExportStore.Account("agency_b", 43L, false)));
        assertThat(service.outboundReaders())
                .containsExactly(
                        new ExportViews.OutboundReader("agency_a", "ACTIVE"),
                        new ExportViews.OutboundReader("agency_b", "REVOKED"));
    }
}
