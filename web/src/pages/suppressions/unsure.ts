// 有過結果不明的解除（含關掉的對話框）：之後看到已處理，不能說沒有送出。
// 跟等待放行的 unsureSends 分開，裡面放的是不同種類的 ID。
export const unsureLifts = new Set<string>()

/** 結果不明那一句的開頭，看最後一次失敗的狀態碼（MASTER.md「結果不明」）；放行、封鎖名單、退訂欄位共用 */
export const unsureLead = (status: number) =>
  status === 0 ? '連線中斷，' : status >= 500 ? '伺服器暫時無法回應，' : '現在查不到結果，'
