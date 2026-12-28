// 有過結果不明的解除（含關掉的對話框）：之後看到已處理，不能說沒有送出。
// 跟等待放行的 unsureSends 分開，裡面放的是不同種類的 ID。
export const unsureLifts = new Set<string>()
