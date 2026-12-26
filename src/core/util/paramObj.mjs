// paramObj.mjs — 參數物件之判型(內部小件,不列入主入口)
//
// 【為何不以 isobj 判】isobj 只看內部標籤:帶 Symbol.toStringTag 之一般物件(模組命名空間式之設定、帶標記之包裝)不被認得——
//   以「非物件視為 {}」處理者選項全數失效而無人察覺,不認得之鍵之檢核亦不報打錯之鍵。故呼叫端所給之設定、選項、注入件一律以 isParamObj 判。
// 【資料仍以 isobj 判】集合之記錄、AI 回覆、JSON 讀回之列、對外請求之結果:其來源為 JSON 或本套件自寫,不會帶標記。
// 本檔不依賴本套件之其他模組(core/util/values 亦取用)。

import isobj from 'wsemi/src/isobj.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'

/**
 * 參數物件之判型:物件(含類別實例),或帶 Symbol.toStringTag 之一般物件
 *
 * @param {*} v 輸入值
 * @returns {Boolean} 回傳是否為參數物件
 * @example
 * console.log([isParamObj({}), isParamObj({ [Symbol.toStringTag]: 'Tagged' }), isParamObj([]), isParamObj(null)])
 * // => [ true, true, false, false ]
 */
export function isParamObj(v) {
    return isobj(v) || isPlainObj(v)
}

export default { isParamObj }
