package com.cdp.export;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** export.md §3：出件區帳號清單（帳號由維運腳本管理，見 tools/outbound）；角色由 SecurityConfig 把關。 */
@RestController
public class OutboundReaderController {

    private final ExportService service;

    public OutboundReaderController(ExportService service) {
        this.service = service;
    }

    record Items(List<ExportViews.OutboundReader> items) {}

    @GetMapping("/api/v1/outbound-readers")
    Items list() {
        return new Items(service.outboundReaders());
    }
}
