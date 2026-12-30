// pathEntry.mjs — 路徑上有無項目之唯一判法(本套件與下游各套件共用)
//
// 【讀不到不等於沒有】fs.existsSync 把占用、權限、一時之讀取失敗一律回 false;以之決定寫入、覆寫、改名、刪除是否完成者,會覆寫仍在之檔,
//   或略過仍在之檔而回報完成。本件只在確定沒有時回 false,判不出者拋錯,由呼叫端停在寫入之前或留待下次。

import isestr from 'wsemi/src/isestr.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import { cutAtChar } from './text.mjs'
import { errText } from './errText.mjs'

/** 訊息所帶原因之上限(字元) */
const REASON_MAX = 160

/**
 * 路徑上有無項目(檔案、資料夾、連結皆算有);讀不到即拋
 *
 * @param {String} file 輸入路徑(非字串或空白字串視為沒有:記錄未載路徑者)
 * @param {String} [what='檔案'] 輸入該項目之名稱(錯誤訊息用)
 * @returns {Boolean} 回傳是否有
 * @throws {Error} 有無讀不到時拋出(訊息「<名稱>讀不到（<原因>）」,不含路徑;原錯誤為 cause,有錯誤碼者附於 code)
 * @example
 * console.log(entryExists('no/such/dir/a.md'), entryExists(undefined), entryExists('.'))
 * // => false false true
 */
export function entryExists(file, what = '檔案') {
    if (!isestr(file)) return false
    const r = fsGetEntryKind(file)
    if (r.error) {
        const e = new Error(`${what}讀不到（${cutAtChar(errText(r.error), REASON_MAX)}）`, { cause: r.error })
        throw r.error?.code ? Object.assign(e, { code: r.error.code }) : e
    }
    return r.success !== 'none'
}

export default { entryExists }
