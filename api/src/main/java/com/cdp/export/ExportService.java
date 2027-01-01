package com.cdp.export;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.cdp.audience.AudienceQueries;
import com.cdp.audience.AudienceStore;
import com.cdp.audience.AudienceVersions;
import com.cdp.audience.DbErrors;
import com.cdp.common.IdGenerator;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.DownloadAbortedException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.FieldError;
import com.cdp.field.DefinitionStatus;
import com.cdp.field.FieldDefinition;
import com.cdp.field.FieldScope;
import com.cdp.field.FieldStore;
import com.cdp.field.Sensitivity;
import com.cdp.journey.Caller;
import com.cdp.profile.IdentifierType;
import com.cdp.query.Page;
import com.cdp.query.PageCursor;

import tools.jackson.databind.JsonNode;

/** export.md §1～§4：預覽、建立、查詢、下載、放到出件區與收回。角色由 SecurityConfig 把關。 */
@Service
public class ExportService {

    static final int PAGE_SIZE = 5_000;
    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;
    private static final int MAX_ATTRIBUTES = 50;
    private static final Pattern ID = Pattern.compile("[0-9A-Za-z]{1,64}");
    private static final Map<IdentifierType, String> HEADERS = Map.of(
            IdentifierType.EMAIL, "Email",
            IdentifierType.PHONE, "手機",
            IdentifierType.MEMBER_ID, "會員編號",
            IdentifierType.LINE_USER_ID, "LINE 使用者 ID",
            IdentifierType.DEVICE_ID, "裝置 ID");

    private static final Logger log = LoggerFactory.getLogger(ExportService.class);

    private final ExportStore store;
    private final AudienceStore audiences;
    private final AudienceVersions versions;
    private final AudienceQueries queries;
    private final FieldStore fields;
    private final IdGenerator ids;
    private final Clock clock;
    private final TransactionTemplate tx;

    public ExportService(
            ExportStore store,
            AudienceStore audiences,
            AudienceVersions versions,
            AudienceQueries queries,
            FieldStore fields,
            IdGenerator ids,
            Clock clock,
            PlatformTransactionManager transactions) {
        this.store = store;
        this.audiences = audiences;
        this.versions = versions;
        this.queries = queries;
        this.fields = fields;
        this.ids = ids;
        this.clock = clock;
        this.tx = new TransactionTemplate(transactions);
    }

    // ---------- 預覽與建立 ----------

    public ExportViews.Preview preview(JsonNode body) {
        requireObject(body);
        String segmentId = segmentId(body);
        List<IdentifierType> identifiers = identifiers(body, 0);
        return withoutValues(() -> {
            Map<String, Integer> pins = pin(segmentId);
            Instant now = now();
            ExportViews.Counts counts = queries.estimating(
                    () -> store.count(queries.pinnedMemberSql(segmentId, pins, now), identifiers));
            return new ExportViews.Preview(pins.get(segmentId), counts, now);
        });
    }

    public ExportViews.Export create(JsonNode body, Caller caller) {
        requireObject(body);
        String segmentId = segmentId(body);
        JsonNode version = body.get("segment_version");
        if (version == null || !version.isIntegralNumber() || !version.canConvertToInt()) {
            throw invalid("segment_version", "必填，須為整數");
        }
        List<IdentifierType> identifiers = identifiers(body, 1);
        return withoutValues(() -> {
            List<ExportColumn> columns = columns(identifiers, body.get("attributes"));
            Map<String, Integer> pins = pin(segmentId);
            if (pins.get(segmentId) != version.asInt()) {
                throw new ApiException(ErrorCode.AUDIENCE_CONFLICT, "受眾已被修改，請重新預覽。");
            }
            String name = audiences.find(segmentId).orElseThrow(ExportService::audienceNotFound).name();
            String exportId = ids.newId();
            try {
                store.insert(new ExportStore.NewExport(
                        exportId, segmentId, name, version.asInt(), pins, columns, caller.userId(), now()));
            } catch (DuplicateKeyException e) {
                throw new ApiException(ErrorCode.EXPORT_IN_PROGRESS, "你對這個受眾的匯出還在製作中。");
            }
            return view(find(exportId), now());
        });
    }

    /** 只讀一次固定版本：版本比對與之後的計算用同一份。 */
    private Map<String, Integer> pin(String segmentId) {
        Map<String, Integer> pins = versions.pin(List.of(segmentId));
        if (!pins.containsKey(segmentId)) {
            throw audienceNotFound();
        }
        return pins;
    }

    // ---------- 查詢 ----------

    public Page<ExportViews.Export> list(String segmentId, String status, String cursor, Integer limit) {
        int size = limit(limit);
        Set<ExportStatus> statuses = EnumSet.noneOf(ExportStatus.class);
        if (status != null) {
            for (String s : status.split(",", -1)) {
                try {
                    statuses.add(ExportStatus.valueOf(s));
                } catch (IllegalArgumentException e) {
                    throw invalid("status", "不是有效的狀態");
                }
            }
        }
        if (segmentId != null && !ID.matcher(segmentId).matches()) {
            throw invalid("segment_id", "格式錯誤");
        }
        PageCursor after = cursor == null ? null : PageCursor.decode(cursor);
        Instant now = now();
        List<ExportStore.Record> rows = store.list(segmentId, statuses, now, after, size + 1);
        String next = null;
        if (rows.size() > size) {
            rows = rows.subList(0, size);
            ExportStore.Record last = rows.get(size - 1);
            next = new PageCursor(last.createdAt(), last.exportId()).encode();
        }
        Map<String, List<ExportViews.Reader>> readers =
                store.readers(rows.stream().map(ExportStore.Record::exportId).toList());
        return new Page<>(
                rows.stream()
                        .map(r -> view(r, now, readers.getOrDefault(r.exportId(), List.of())))
                        .toList(),
                next);
    }

    public ExportViews.Detail get(String exportId) {
        ExportStore.Record record = find(exportId);
        ExportViews.Export export = view(record, now());
        Integer suppressed = null;
        if (export.status() == ExportStatus.READY) {
            try {
                suppressed = withoutValues(() -> queries.limited(() -> store.countSuppressed(exportId)));
            } catch (ApiException e) {
                if (e.code() != ErrorCode.AUDIENCE_QUERY_TIMEOUT) {
                    throw e;
                }
            }
        }
        return new ExportViews.Detail(export, suppressed);
    }

    public Page<ExportViews.Event> events(String exportId, String cursor, Integer limit) {
        int size = limit(limit);
        PageCursor after = cursor == null ? null : PageCursor.decode(cursor);
        if (after != null && !after.id().matches("[0-9]{1,18}")) {
            throw invalid("cursor", "游標格式錯誤");
        }
        find(exportId);
        List<ExportStore.EventRow> rows = store.events(exportId, after, size + 1);
        String next = null;
        if (rows.size() > size) {
            rows = rows.subList(0, size);
            ExportStore.EventRow last = rows.get(size - 1);
            next = new PageCursor(last.event().at(), Long.toString(last.seq())).encode();
        }
        return new Page<>(rows.stream().map(ExportStore.EventRow::event).toList(), next);
    }

    // ---------- 出件區 ----------

    public List<ExportViews.OutboundReader> outboundReaders() {
        return store.accounts().stream()
                .map(a -> new ExportViews.OutboundReader(a.name(), a.canLogin() ? "ACTIVE" : "REVOKED"))
                .toList();
    }

    /** export.md §3 的檢查順序：匯出存在、狀態、帳號存在、帳號沒撤銷。 */
    public ExportViews.Export share(String exportId, String reader, Caller caller) {
        // 製作中的那一列由製作交易鎖著：先不上鎖看狀態，免得等到做完（READY 不會再變回來）
        if (withoutValues(() -> find(exportId)).status() != ExportStatus.READY) {
            throw notReady();
        }
        return withoutValues(() -> tx.execute(status -> {
            ExportStore.Record record = lock(exportId);
            if (record.status() != ExportStatus.READY) {
                throw notReady();
            }
            // 拿到鎖之後才看時間：等鎖的期間可能已經到期
            Instant now = now();
            if (!now.isBefore(record.expiresAt())) {
                throw new ApiException(ErrorCode.EXPORT_EXPIRED, "名單已到期。");
            }
            ExportStore.Account account = store.account(reader)
                    .orElseThrow(() -> new ApiException(ErrorCode.OUTBOUND_READER_NOT_FOUND, "找不到這個出件區帳號。"));
            if (!account.canLogin()) {
                throw new ApiException(ErrorCode.OUTBOUND_READER_REVOKED, "這個出件區帳號已撤銷。");
            }
            if (store.share(exportId, account, caller.userId(), now)) {
                store.insertReaderEvent(ids.newId(), exportId, caller.userId(), now, "SHARED", account.name());
            }
            return view(record, now);
        }));
    }

    public ExportViews.Export unshare(String exportId, String reader, Caller caller) {
        // 不是 READY 就沒有指定可收回：不上鎖，直接回現況
        ExportStore.Record current = withoutValues(() -> find(exportId));
        if (current.status() != ExportStatus.READY) {
            return view(current, now());
        }
        return withoutValues(() -> tx.execute(status -> {
            ExportStore.Record record = lock(exportId);
            Instant now = now();
            // EXPIRED 的 readers 視為空：不動、不記
            boolean expired = record.status() == ExportStatus.READY && !now.isBefore(record.expiresAt());
            if (!expired && store.unshare(exportId, reader)) {
                store.insertReaderEvent(ids.newId(), exportId, caller.userId(), now, "UNSHARED", reader);
            }
            return view(record, now);
        }));
    }

    private static ApiException notReady() {
        return new ApiException(ErrorCode.EXPORT_NOT_READY, "名單還沒做好或製作失敗。");
    }

    private ExportStore.Record lock(String exportId) {
        Optional<ExportStore.Record> found =
                ID.matcher(exportId).matches() ? store.lockExport(exportId) : Optional.empty();
        return found.orElseThrow(ExportService::exportNotFound);
    }

    // ---------- 下載 ----------

    /** 檢查可否下載並記一筆 DOWNLOADED（已提交）；寫不進去就丟例外、不給檔案。 */
    public ExportStore.Record startDownload(String exportId, Caller caller) {
        ExportStore.Record record = find(exportId);
        if (record.status() != ExportStatus.READY) {
            throw new ApiException(ErrorCode.EXPORT_NOT_READY, "名單還沒做好或製作失敗。");
        }
        Instant now = now();
        if (!now.isBefore(record.csvExpiresAt()) || !now.isBefore(record.expiresAt())) {
            throw new ApiException(ErrorCode.EXPORT_CSV_EXPIRED, "CSV 的下載期限已過。");
        }
        return withoutValues(() -> {
            store.insertDownload(ids.newId(), exportId, caller.userId(), now);
            return record;
        });
    }

    /**
     * 從快照分頁讀、邊讀邊寫。每一頁各自取連線、重查封鎖、看有沒有到 expires_at；讀到的總列數要等於快照的 exported。
     *
     * @throws DownloadAbortedException 到期或列數不符
     */
    public void writeCsv(ExportStore.Record record, OutputStream out) throws IOException {
        List<ExportColumn> columns = record.columns();
        write(out, CsvWriter.BOM + CsvWriter.line(columns.stream().map(ExportColumn::header).toList()));
        int total = record.counts().exported();
        int read = 0;
        int after = 0;
        while (read < total) {
            if (!now().isBefore(record.expiresAt())) {
                throw new DownloadAbortedException(record.exportId(), "expired");
            }
            List<ExportStore.SnapshotRow> rows = store.page(record.exportId(), columns, after, PAGE_SIZE);
            if (rows.isEmpty() || read + rows.size() > total) {
                throw new DownloadAbortedException(record.exportId(), "row count mismatch");
            }
            // 逐列寫：不另外組一份整頁的字串與 bytes
            for (ExportStore.SnapshotRow row : rows) {
                if (!row.suppressed()) {
                    write(out, CsvWriter.line(cells(row)));
                }
            }
            read += rows.size();
            after = rows.get(rows.size() - 1).rowNo();
        }
    }

    private static List<String> cells(ExportStore.SnapshotRow row) {
        List<String> out = new ArrayList<>(row.cells());
        for (int i = 0; i < out.size(); i++) {
            if (row.json().get(i)) {
                out.set(i, CsvWriter.compact(out.get(i)));
            }
        }
        return out;
    }

    private static void write(OutputStream out, String text) throws IOException {
        out.write(text.getBytes(StandardCharsets.UTF_8));
    }

    // ---------- 共用 ----------

    private ExportStore.Record find(String exportId) {
        Optional<ExportStore.Record> found = ID.matcher(exportId).matches() ? store.find(exportId) : Optional.empty();
        return found.orElseThrow(ExportService::exportNotFound);
    }

    private static ApiException exportNotFound() {
        return new ApiException(ErrorCode.EXPORT_NOT_FOUND, "找不到這份匯出。");
    }

    private ExportViews.Export view(ExportStore.Record r, Instant now) {
        return view(r, now, store.readers(List.of(r.exportId())).getOrDefault(r.exportId(), List.of()));
    }

    private static ExportViews.Export view(
            ExportStore.Record r, Instant now, List<ExportViews.Reader> readers) {
        boolean ready = r.status() == ExportStatus.READY;
        boolean expired = ready && !now.isBefore(r.expiresAt());
        return new ExportViews.Export(
                r.exportId(),
                r.segmentId(),
                r.segmentName(),
                r.segmentVersion(),
                expired ? ExportStatus.EXPIRED : r.status(),
                r.failure(),
                r.columns(),
                r.counts(),
                r.createdBy(),
                r.createdAt(),
                r.snapshotAt(),
                r.csvExpiresAt(),
                r.expiresAt(),
                ready && !expired && now.isBefore(r.csvExpiresAt()),
                expired ? List.of() : readers,
                r.purgedAt());
    }

    /** 建立當下固定的欄位：先識別碼（固定順序）、後屬性（依請求順序）。 */
    private List<ExportColumn> columns(List<IdentifierType> identifiers, JsonNode attributes) {
        if (attributes == null || !attributes.isArray() || attributes.size() > MAX_ATTRIBUTES) {
            throw invalid("attributes", "必填，最多 " + MAX_ATTRIBUTES + " 個欄位");
        }
        List<ExportColumn> out = new ArrayList<>();
        Set<String> headers = new HashSet<>();
        for (IdentifierType type : IdentifierType.values()) {
            if (identifiers.contains(type)) {
                String header = HEADERS.get(type);
                headers.add(header.toLowerCase(Locale.ROOT));
                out.add(new ExportColumn(ExportColumn.IDENTIFIER, type.name(), header, null, null, null));
            }
        }
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < attributes.size(); i++) {
            String path = "attributes[" + i + "]";
            JsonNode id = attributes.get(i);
            if (!id.isString() || !ID.matcher(id.asString()).matches() || !seen.add(id.asString())) {
                throw invalid(path, "不是有效的欄位，或重複");
            }
            FieldDefinition field = fields.findById(id.asString())
                    .filter(f -> f.scope() == FieldScope.PROFILE && f.status() == DefinitionStatus.ACTIVE)
                    .orElseThrow(() -> invalid(path, "只能選啟用中的客戶屬性"));
            String header = field.displayName() == null ? field.key() : field.displayName();
            if (field.sensitivity() == Sensitivity.RESTRICTED) {
                throw invalid(path, "「" + header + "」是高度敏感欄位，不能匯出");
            }
            // 加上代碼後仍可能撞到別的欄位的顯示名稱：加到不重複為止
            while (!headers.add(header.toLowerCase(Locale.ROOT))) {
                header = header + "（" + field.key() + "）";
            }
            out.add(new ExportColumn(
                    ExportColumn.ATTRIBUTE,
                    field.key(),
                    header,
                    field.fieldId(),
                    field.dataType().name(),
                    field.sensitivity().name()));
        }
        return out;
    }

    private static String segmentId(JsonNode body) {
        JsonNode id = body.get("segment_id");
        if (id == null || !id.isString() || !ID.matcher(id.asString()).matches()) {
            throw invalid("segment_id", "必填");
        }
        return id.asString();
    }

    private static List<IdentifierType> identifiers(JsonNode body, int min) {
        JsonNode list = body.get("identifiers");
        int max = IdentifierType.values().length;
        if (list == null || !list.isArray() || list.size() < min || list.size() > max) {
            throw invalid("identifiers", "必填，須選 " + min + " 到 " + max + " 種");
        }
        List<IdentifierType> out = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            IdentifierType type = null;
            for (IdentifierType t : IdentifierType.values()) {
                if (list.get(i).isString() && t.name().equals(list.get(i).asString())) {
                    type = t;
                }
            }
            if (type == null || out.contains(type)) {
                throw invalid("identifiers[" + i + "]", "不是有效的識別碼類型，或重複");
            }
            out.add(type);
        }
        return out;
    }

    private static void requireObject(JsonNode body) {
        if (body == null || !body.isObject()) {
            throw invalid("body", "須為物件");
        }
    }

    private static int limit(Integer limit) {
        int size = limit == null ? DEFAULT_LIMIT : limit;
        if (size < 1 || size > MAX_LIMIT) {
            throw invalid("limit", "須介於 1 到 " + MAX_LIMIT);
        }
        return size;
    }

    /** 資料庫訊息可能帶客戶資料或條件的值：只記類別與 SQLSTATE。連不上照平常轉 503。 */
    private static <T> T withoutValues(Supplier<T> work) {
        try {
            return work.get();
        } catch (DataAccessResourceFailureException e) {
            throw e;
        } catch (DataAccessException e) {
            log.error("export request failed error={}", DbErrors.describe(e));
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "系統發生錯誤，請提供 request_id 回報。");
        }
    }

    private static ApiException audienceNotFound() {
        return new ApiException(ErrorCode.AUDIENCE_NOT_FOUND, "找不到這個受眾。");
    }

    private static ApiException invalid(String field, String message) {
        return new ApiException(
                ErrorCode.VALIDATION_FAILED, "請求內容不正確。", List.of(new FieldError(field, message)));
    }

    /** PostgreSQL 只存到微秒。 */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
