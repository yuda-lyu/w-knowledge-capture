// errText.mjs — 所拋之值之文字(日誌、紀錄與錯誤訊息共用;套件內部件,不自主入口匯出)
//
// 【為何不直接取 message】可注入之函數(抓取器、domain、AI 呼叫、掛點)可拋任何值:拋字串者取 message 得 undefined、拋無訊息之物件者
//   String(e) 得 '[object Object]',紀錄即成空白或無意義之字樣。
// 【必回非空字串】無訊息可取者回固定字樣:空字串會被「有錯誤文字即失敗」之判斷當成沒有錯誤。

import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'

/** 所拋之值無訊息可取時之固定字樣 */
export const UNKNOWN_ERROR = '未知錯誤'

/**
 * 所拋之值之文字:錯誤取其 message、字串原樣、物件取其 message 或內容(wsemi getErrorMessage);無可取者(null、空訊息、只含空白)回 UNKNOWN_ERROR
 *
 * 不壓行、不截斷:入日誌者另經 oneline,入庫者另經 cutAtChar
 *
 * @param {*} e 輸入所拋之值
 * @returns {String} 回傳非空之文字
 * @example
 * console.log([errText(new Error('HTTP 503')), errText('HTTP 503'), errText({ code: 5 }), errText(new Error('')), errText(null)])
 * // => [ 'HTTP 503', 'HTTP 503', '{"code":5}', '未知錯誤', '未知錯誤' ]
 */
export function errText(e) {
    const s = getErrorMessage(e)
    return typeof s === 'string' && s.trim() ? s : UNKNOWN_ERROR
}

export default errText
