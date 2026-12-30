// settingSamples.mjs — 各設定型別之邊界樣本(core/settingsDefault 之 SETTING_TYPES;各套件之設定測試同一份;不帶 .test. 中綴)
//
// 【為何一份】設定型別只定義於抓取套件(SETTING_TYPES),各套件之設定測試逐鍵餵同一組合格值與不合格值;樣本各寫一份時,型別之值域一改即有套件漏改,
//   或漏列新增之型別。抓取套件之測試直接取本檔,摘要、關聯、提煉之測試經各自之 test/tools/captureForTest.mjs 取用。
// 【形狀】SETTING_SAMPLES[型別名] ＝ { valid:合格值(逐鍵覆寫時取與預設不同者,故至少兩個), invalid:不合格值 };鍵集恰為 SETTING_TYPES 之全部型別
//   (守門在抓取套件之 unit-settings:新增型別而未補樣本即紅)。值供比對之用,使用端不就地修改(深層凍結)。

/** 深層凍結(函數與 RegExp 不走訪) */
const freeze = (v) => {
    if (v && typeof v === 'object' && !(v instanceof RegExp)) {
        Object.values(v).forEach(freeze)
        Object.freeze(v)
    }
    return v
}

/**
 * 各設定型別之合格值與不合格值(形狀見檔頭)
 *
 * @type {Object}
 */
export const SETTING_SAMPLES = freeze({
    // 上限:個數類同 wsemi iseint 之 count(4294967295),計時類同 timer(2147483647;逾此者 setTimeout 立即觸發)
    pint: { valid: [7, 8, 4294967295], invalid: [0, -1, 1.5, '5', NaN, null, Infinity, 4294967296, 1e21] },
    // 連接埠號:1～65535(0 為由系統指派,不是可連線之埠)
    port: { valid: [1, 19999, 65535], invalid: [0, -1, 1.5, '5', NaN, null, Infinity, 65536, 4294967295] },
    p0int: { valid: [7, 8, 4294967295], invalid: [-1, 1.5, '5', NaN, null, Infinity, 4294967296] },
    ptimer: { valid: [7, 8, 2147483647], invalid: [0, -1, 1.5, '5', NaN, null, Infinity, 2147483648] },
    p0num: { valid: [0.5, 2.5], invalid: [-0.1, '1', NaN, Infinity, null] },
    // 冷卻加長倍率(ai.cooldownGrowth;w-dispatch-ai 之 cooldownGrowth):≥ 1 之有限數(1＝不加長);小於 1、數字字串、非有限數不合
    growth: { valid: [1.5, 4], invalid: [0.5, 0, -1, '4', NaN, Infinity, null] },
    ratio: { valid: [0.5, 0.3], invalid: [1.5, -0.1, '0.5', NaN, null] },
    bool: { valid: [true, false], invalid: ['true', 1, 0, null] },
    str: { valid: ['custom', 'custom2'], invalid: [1, null, ['x']] },
    // 環境變數名(金鑰檔之 KEY=value 之 KEY;只認英數與底線):空字串合格(＝不使用);非字串、含連字號／空白／點者不合
    envName: { valid: ['CUSTOM_KEY', 'KEY2'], invalid: [1, null, ['x'], 'a-b', 'a b', 'a.b'] },
    strArr: { valid: [['a'], ['b', 'c']], invalid: ['a', [1], [null], null, {}] },
    strArrOrNull: { valid: [['a'], null], invalid: ['a', [1], {}, 0] },
    // 健全閘偵測器陣列或 null:非空陣列、每項 { id 唯一, kind 為健全閘類別, test 函數 };空陣列不合(整組取代之語意)、kind 不在類別不合、缺 test 不合
    detectorsOrNull: { valid: [null, [{ id: 'x', kind: 'paywall', test: () => null }]], invalid: ['a', [], [{ id: 'x', kind: 'paywall' }], [{ id: 'x', kind: 'wall', test: () => null }], [{ id: 'x', kind: 'paywall', test: () => null }, { id: 'x', kind: 'paywall', test: () => null }], {}, 0] },
    objArr: { valid: [[{ id: 'x' }], [{ a: 1 }, { b: 2 }]], invalid: [{}, [1], ['x'], 'x', null] },
    fn: { valid: [() => 'custom'], invalid: ['x', null, {}, 1] },
    patterns: { valid: [[/custom/i], [{ p: 'custom', f: 'i' }], [{ p: 'custom' }]], invalid: [['x'], [{ f: 'i' }], [{ p: 'x', f: 1 }], [null], 'x', null] },
    timeouts: { valid: [{ 'x:y': 1000 }, { 'x:y': 2147483647 }], invalid: [{ a: 0 }, { a: 1.5 }, { a: '5' }, { a: 2147483648 }, [], 'x', null] },
    seat: {
        valid: [{ use: 'x:y' }, { use: 'x:y', fallback: ['a:b'], timeoutMs: 1 }],
        invalid: ['x', {}, { use: '' }, { use: 'a', typo: 1 }, { use: 'a', fallback: 'b' }, { use: 'a', fallback: [1] }, { use: 'a', timeoutMs: 0 }, { use: 'a', timeoutMs: 2147483648 }, { use: 'a', timeoutMs: '5' }, null],
    },
    // 領域發現席位 capture.discover.ai 用之(null＝無席位、不發現);下游套件之「沿用另一席位」亦用
    seatOrNull: {
        valid: [{ use: 'x:y' }, null, { use: 'x:y', fallback: ['a:b'], budgetMs: 1 }],
        invalid: ['x', {}, { use: '' }, { use: 'a', typo: 1 }, { use: 'a', fallback: 'b' }, { use: 'a', timeoutMs: 0 }, { use: 'a', budgetMs: 2147483648 }, 0, false],
    },
    pools: {
        valid: [{ oc: { log: 'x:/logs/opencode.log', resetUtcHour: 0 } }, { oc: { log: 'auto', resetUtcHour: 23 } }, { oc: {} }, {}],
        invalid: [
            'x', null, [], 1, { oc: 'auto' }, { oc: null }, { oc: [] }, { other: {} }, { oc: {}, other: {} }, { oc: { log: '' } }, { oc: { log: 1 } },
            { oc: { resetUtcHour: 24 } }, { oc: { resetUtcHour: -1 } }, { oc: { resetUtcHour: 1.5 } }, { oc: { resetUtcHour: '0' } }, { oc: { typo: 1 } },
        ],
    },
    limits: { valid: [{ 'x:y': 30000 }, { 'x:y': 0 }, {}], invalid: [{ a: -1 }, { a: 1.5 }, { a: '5' }, { a: null }, { a: 4294967296 }, [], 'x', null] },
})

export default { SETTING_SAMPLES }
