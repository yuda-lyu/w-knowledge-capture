// httpCode.mjs — HTTP 狀態碼是否代表「已收到目標之回應」(唯一判準;netGuard、fetchPolicy、listFetchStage 共用)
//
// 【為何不能只看有沒有狀態碼】407 是本機代理要求驗證,不是目標之回應;3xx 只代表轉址途中之某一跳有回應——w-fetch-web 之 curl 逐跳跟隨轉址,
//   下一跳斷線或被導到內網(如公用網路之登入頁、被 DNS 擋下之網域)時,失敗結果仍帶先前收到之 3xx。

/**
 * 狀態碼是否代表已收到目標之 HTTP 回應(407 與 3xx 不算)
 *
 * @param {Integer} code 輸入 HTTP 狀態碼，取不到為 0
 * @returns {Boolean} 回傳是否已收到目標之回應
 * @example
 * console.log(isTargetReplyCode(200), isTargetReplyCode(503), isTargetReplyCode(302), isTargetReplyCode(407), isTargetReplyCode(0))
 * // => true true false false false
 */
export function isTargetReplyCode(code) {
    return Number.isInteger(code) && code > 0 && code !== 407 && !(code >= 300 && code <= 399)
}

export default isTargetReplyCode
