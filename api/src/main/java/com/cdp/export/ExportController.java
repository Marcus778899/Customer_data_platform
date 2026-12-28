package com.cdp.export;

import java.io.IOException;
import java.time.LocalDate;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.cdp.audience.DbErrors;
import com.cdp.common.web.ApiException;
import com.cdp.common.web.DownloadAbortedException;
import com.cdp.common.web.ErrorCode;
import com.cdp.common.web.PlatformProperties;
import com.cdp.journey.Caller;
import com.cdp.query.Page;

import tools.jackson.databind.JsonNode;

/** export.md §3、§4；角色由 SecurityConfig 把關。 */
@RestController
@RequestMapping("/api/v1/exports")
public class ExportController {

    private static final Logger log = LoggerFactory.getLogger(ExportController.class);

    private final ExportService service;
    private final PlatformProperties platform;

    public ExportController(ExportService service, PlatformProperties platform) {
        this.service = service;
        this.platform = platform;
    }

    @PostMapping("/preview")
    public ExportViews.Preview preview(@RequestBody JsonNode body) {
        return service.preview(body);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ExportViews.Export create(@RequestBody JsonNode body, Authentication auth) {
        return service.create(body, Caller.of(auth));
    }

    @GetMapping
    public Page<ExportViews.Export> list(
            @RequestParam(name = "segment_id", required = false) String segmentId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit) {
        return service.list(segmentId, status, cursor, limit);
    }

    @GetMapping("/{exportId}")
    public ExportViews.Detail get(@PathVariable String exportId) {
        return service.get(exportId);
    }

    @GetMapping("/{exportId}/events")
    public Page<ExportViews.Event> events(
            @PathVariable String exportId,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit) {
        return service.events(exportId, cursor, limit);
    }

    @PutMapping("/{exportId}/readers/{name}")
    public ExportViews.Export share(
            @PathVariable String exportId, @PathVariable String name, Authentication auth) {
        return service.share(exportId, name, Caller.of(auth));
    }

    @DeleteMapping("/{exportId}/readers/{name}")
    public ExportViews.Export unshare(
            @PathVariable String exportId, @PathVariable String name, Authentication auth) {
        return service.unshare(exportId, name, Caller.of(auth));
    }

    /**
     * 直接在請求執行緒寫回應（不用非同步：SecurityConfig 只放行 ERROR 轉送）。送出後出錯就往外丟，讓連線中斷，不可正常收尾。
     */
    @GetMapping("/{exportId}/csv")
    public void csv(
            @PathVariable String exportId,
            Authentication auth,
            HttpServletRequest request,
            HttpServletResponse response) {
        // Spring 會用 GET 的方法處理 HEAD
        if ("HEAD".equals(request.getMethod())) {
            response.setHeader(HttpHeaders.ALLOW, "GET");
            throw new ApiException(ErrorCode.METHOD_NOT_ALLOWED, "不支援這個 HTTP 方法。");
        }
        ExportStore.Record record = service.startDownload(exportId, Caller.of(auth));
        response.setContentType("text/csv; charset=utf-8");
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader(
                HttpHeaders.CONTENT_DISPOSITION,
                CsvWriter.contentDisposition(
                        exportId, record.segmentName(), LocalDate.ofInstant(record.snapshotAt(), platform.zone())));
        try {
            service.writeCsv(record, response.getOutputStream());
        } catch (IOException e) {
            // 寫不出去：多半是使用者自己取消下載，連線已經不能用
            log.info("export download interrupted export_id={} error={}", exportId, e.getClass().getSimpleName());
        } catch (RuntimeException | Error e) {
            // Error（例：記憶體不足）也要走這裡：已送出就中斷連線，不接任何內容
            String reason = e instanceof DownloadAbortedException ? e.getMessage() : DbErrors.describe(e);
            log.error("export download failed export_id={} error={}", exportId, reason);
            if (response.isCommitted()) {
                throw new DownloadAbortedException(exportId, e.getClass().getSimpleName());
            }
            // 還沒送出任何位元組：丟掉緩衝，照一般錯誤回應
            response.resetBuffer();
            response.setContentType(null);
            response.setHeader(HttpHeaders.CONTENT_DISPOSITION, null);
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "系統發生錯誤，請提供 request_id 回報。");
        }
    }
}
