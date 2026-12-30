// resendTarget.mjs — 同名對象之重送判定:以名稱指定對象之維運作業中斷後,同一指令再送一次應作用於哪一個對象(四套件同一份)
//
// 【為何須一份】同一名稱可有兩個以上之對象,主對象依其內容(版本、件數、更新時刻)選出;作業本身會改變這些內容,主從隨之改變——
//   重送時若只重新選主對象,動到的是另一個對象,原來那一個停在做了一半之處。
// 【判定之序】①有未完成者 → 續作它(多個者取時刻最新者);②無未完成者而有判不出者 → 停下(讀不到不得當成已完成而改做另一個);
//   ③有已完成而管線尚未消化者 → 不動任何對象;④以上皆無 → 主對象。
// 【狀態由呼叫端判】各對象是否未完成(標記檔、意圖、待判)屬各套件之資料,本件只定其先後。

import isarr from 'wsemi/src/isarr.mjs'
import { strOf as s, cmp, msOfTimeTZ } from '../util/values.mjs'
import { isParamObj } from '../util/paramObj.mjs'

/**
 * 對象之狀態之全集:undone 前次未完成、unknown 判不出是否未完成、done 前次已完成而尚未消化、none 沒有前次之作業
 *
 * @type {Array}
 */
export const RESEND_STATES = Object.freeze(['undone', 'unknown', 'done', 'none'])

/**
 * 重送之對象(檔頭【判定之序】)
 *
 * @param {Array} list 輸入同名之各對象 [{ id:對象 id, state:RESEND_STATES 之一, at?:前次作業之時刻(帶時差之時刻字串), … }](其餘欄位原樣交回)
 * @param {Object|null} primary 輸入主對象(沒有前次作業時所取者;同 list 內之項或任一物件,無則 null)
 * @returns {Object|null} 回傳 { mode:'resume'(續作)|'blocked'(停下)|'done'(不動)|'fresh'(主對象), item:所取之項(原參照) };皆無回 null
 * @throws {Error} list 非陣列、任一項非物件或其 state 不在清單時拋出(當成沒有前次之作業,即改做另一個對象)
 * @example
 * const a = { id: 'a', state: 'undone', at: '2026-09-01T00:00:00Z' }
 * const b = { id: 'b', state: 'undone', at: '2026-09-02T00:00:00Z' }
 * const c = { id: 'c', state: 'none' }
 * console.log(resendTargetOf([a, b, c], c), resendTargetOf([c], c).mode, resendTargetOf([], null))
 * // => { mode: 'resume', item: { id: 'b', state: 'undone', at: '2026-09-02T00:00:00Z' } } fresh null
 */
export function resendTargetOf(list, primary) {

    //check
    if (!isarr(list)) throw new Error('invalid list: must be an array')
    list.forEach((x, i) => {
        if (!isParamObj(x) || !RESEND_STATES.includes(x.state)) throw new Error(`invalid list[${i}].state: must be one of ${RESEND_STATES.join(', ')}`)
    })

    const of = (state) => list.filter((x) => x.state === state)
    // 時刻無法解析者排在最後(分不出新舊);同時刻者依 id 之碼元序,輸入之次序不影響結果
    const msOf = (x) => {
        const t = msOfTimeTZ(x.at)
        return Number.isFinite(t) ? t : -Infinity
    }
    const newer = (a, b) => {
        const [ta, tb] = [msOf(a), msOf(b)]
        return ta === tb ? cmp(s(a.id), s(b.id)) : (ta > tb ? -1 : 1)
    }
    const pick = (mode, items) => (items.length ? { mode, item: [...items].sort(newer)[0] } : null)
    return pick('resume', of('undone')) || pick('blocked', of('unknown')) || pick('done', of('done')) || (isParamObj(primary) ? { mode: 'fresh', item: primary } : null)
}

export default { RESEND_STATES, resendTargetOf }
