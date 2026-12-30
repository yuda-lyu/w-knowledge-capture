// blankChars.mjs — 比對用鍵(概念、線索、段落)之空白類字元(內部小件,不列入主入口)
//
// 【為何不只用 \s】JavaScript 之 \s 含半形、全形空白與 BOM(U+FEFF),不含零寬空格(U+200B)、零寬不連字(U+200C)、零寬連字(U+200D)、
//   字詞連接(U+2060);網頁與模型輸出之文字常夾帶這些看不見之字元,同一詞、同一段落因此得到不同之鍵(分群分裂、重複之內容認不出來)。
//   只用於組鍵:入庫之文字原樣保留。

const BLANKS = /[\s\u{200B}-\u{200D}\u{2060}]+/gu

/**
 * 去掉全部空白類字元(檔頭)
 *
 * @param {String} s 輸入字串
 * @returns {String} 回傳去除後之字串
 * @example
 * console.log(dropBlanks(`注意力 ${String.fromCodePoint(0x200B)}機制`))
 * // => 注意力機制
 */
export function dropBlanks(s) {
    return s.replace(BLANKS, '')
}

/**
 * 去掉檔首之 BOM(恰一個):部分編輯器存檔時會於檔首加上它,JSON.parse 視為非法字元。只處理讀入之文字,不改寫檔案
 *
 * @param {String} s 輸入檔案文字
 * @returns {String} 回傳去掉檔首 BOM 後之文字
 * @example
 * console.log(JSON.parse(dropBom(`${String.fromCodePoint(0xFEFF)}{"a":1}`)))
 * // => { a: 1 }
 */
export function dropBom(s) {
    return String(s).replace(/^\u{FEFF}/u, '')
}

export default { dropBlanks, dropBom }
