// uniquePath.mjs — 封存檔與副本之不撞名路徑(本套件與下游各套件共用)
//
// 【為何須一份】封存狀態檔、封存 md、手改之副本、評分報表皆以輪次或時戳命名,同一時戳可能寫兩次(同一輪對同一對象封存兩次、同一秒內兩次執行);
//   直接寫入會覆寫前一份——封存之目的即留存,覆寫等於沒有封存。
// 【有無讀不到者拋】當成沒有即以該名改名或複製,覆寫的正是要留存之檔(core/util/pathEntry 之 entryExists)。

import { entryExists } from './util/pathEntry.mjs'

/** 序號之上限:逾此數代表時戳沒有前進或誤用同一時戳反覆執行,拋錯而不再找 */
const MAX_SEQ = 1000

/**
 * 不撞名之路徑:已有者於副檔名前加 -1、-2…;給 sameAs 者,遇既有之檔為同一份內容即沿用其路徑
 *
 * @param {String} base 輸入不含副檔名之路徑
 * @param {String} [ext=''] 輸入副檔名(含點)
 * @param {Function} [sameAs=null] 輸入既有之檔是否即要存者 (路徑)=>Boolean
 * @returns {String} 回傳尚不存在之路徑,或 sameAs 認可之既有路徑
 * @throws {Error} 撞名逾上限,或既有之檔有無讀不到時拋出
 * @example
 * console.log(uniquePathOf('no/such/dir/c1.T1', '.manual.txt'))
 * // => no/such/dir/c1.T1.manual.txt
 */
export function uniquePathOf(base, ext = '', sameAs = null) {
    for (let n = 0; n < MAX_SEQ; n++) {
        const file = `${base}${n ? `-${n}` : ''}${ext}`
        if (!entryExists(file, '同名之封存檔') || sameAs?.(file)) return file
    }
    throw new Error(`封存檔撞名逾 ${MAX_SEQ} 份：${base}${ext}`)
}

export default { uniquePathOf }
