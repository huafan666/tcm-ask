// test-yangming.js — 阳明篇新方判别测试
// 验证: 大承气/小承气/猪苓汤/茵陈蒿/栀子檗皮/麻黄连翘/吴茱萸/麻子仁 判据
const path = require('path')
const { loadAll } = require('./core/loader.js')
const { Engine } = require('./engine/engine.js')
const { Asker } = require('./engine/asker.js')

const root = path.resolve('plugins')
const { registry } = loadAll(root)
let pass = 0, fail = 0
const check = (label, cond, detail) => {
  if (cond) { pass++; console.log('  ✓', label) }
  else { fail++; console.log('  ✗', label, detail || '') }
}

function makeEngine() {
  return new Engine(registry)
}

// ===== 承气纯热门槛 =====
console.log('\n[1] 大承气: 纯热+身体好+便秘+不放屁+左腹按痛 → 大承气成立')
{
  const e = makeEngine()
  e.setDirect('喜冷饮或吃冰', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  e.setDirect('气色差或面色不好', 'no')
  e.setDirect('放屁或转矢气', 'no')
  e.setDirect('左下腹(大肠)按痛', 'yes')
  check('大承气汤成立', e.state['大承气汤'] === 'yes', `实际=${e.state['大承气汤']}`)
  // 「不放屁」只否定掉小承气的一条路径；它还有 213/214 条那两条（多汗/潮热+谵语）没被问到，
  // 所以这里只能断言「没成立」，断言 'no' 会是 OR 语义下不成立的强结论。
  check('小承气未成立(不放屁)', e.state['小承气汤'] !== 'yes', `实际=${e.state['小承气汤']}`)
}

console.log('\n[2] 大承气: 佐证只命中潮热(无按痛不屁) → 仍成立')
{
  const e = makeEngine()
  e.setDirect('喜冷饮或吃冰', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  e.setDirect('气色差或面色不好', 'no')
  e.setDirect('潮热', 'yes')
  check('大承气汤成立(潮热佐证)', e.state['大承气汤'] === 'yes', `实际=${e.state['大承气汤']}`)
}

console.log('\n[2b] 大承气: 佐证譫语单独触发')
{
  const e = makeEngine()
  e.setDirect('喜冷饮或吃冰', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  e.setDirect('气色差或面色不好', 'no')
  e.setDirect('譫语', 'yes')
  check('大承气汤成立(譫语佐证)', e.state['大承气汤'] === 'yes', `实际=${e.state['大承气汤']}`)
}

console.log('\n[3] 大承气禁忌输出(含虚证禁用)')
{
  const e = makeEngine()
  e.setDirect('喜冷饮或吃冰', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  e.setDirect('气色差或面色不好', 'no')
  e.setDirect('放屁或转矢气', 'no')
  e.setDirect('左下腹(大肠)按痛', 'yes')
  const ci = e.contraindications()
  check('含纯热前提', ci.some(x => x.includes('纯热')))
  check('含虚证禁用', ci.some(x => x.includes('虚证')))
  check('含放屁不宜', ci.some(x => x.includes('佐证') || x.includes('放屁')))
}

console.log('\n[4] 小承气: 纯热+大便硬+放屁 → 小承气成立, 大承气未成')
{
  const e = makeEngine()
  e.setDirect('喜冷饮或吃冰', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  e.setDirect('放屁或转矢气', 'yes')
  check('小承气汤成立', e.state['小承气汤'] === 'yes', `实际=${e.state['小承气汤']}`)
  // 注意：needs 的多条路径是 OR，只否掉「不放屁」那一条推不出整方不成立。
  // 要判 no 必须所有路径都被阻断，所以这里先断言「没有成立」。
  check('大承气未成立(放屁)', e.state['大承气汤'] !== 'yes', `实际=${e.state['大承气汤']}`)
  // 要判 no 必须「所有路径都被阻断」（OR 语义）。把剩下的路径一条条关掉才算数。
  const e2 = makeEngine()
  for (const [n, v] of [['喜冷饮或吃冰', 'yes'], ['恶寒', 'no'], ['便秘', 'yes'],
    ['放屁或转矢气', 'yes'], ['发热', 'no'], ['汗出', 'no'],
    ['气色差或面色不好', 'no'], ['潮热', 'no'], ['譫语', 'no'], ['左下腹(大肠)按痛', 'no'],
    ['口噤', 'no'], ['胸满', 'no'], ['四肢微急难以屈伸', 'no'],
    ['腹胀满', 'no'], ['大实痛(拒按)', 'no'],
    ['下利', 'no'], ['心下痞(但满不痛、按之濡)', 'no'],
    ['刚生完孩子', 'no'], ['产后恶露排不干净', 'no'],
    // 208 条那条路径（手足濈然汗出 + 大便硬 + 不恶寒）也要一并关掉
    ['手汗', 'no']]) e2.setDirect(n, v)
  check('所有路径都被阻断 → 大承气判否', e2.state['大承气汤'] === 'no', `实际=${e2.state['大承气汤']}`)
}

console.log('\n[4b] 阳明外证: 身热+汗自出+不恶寒+大便不通+气色不差 → 大承气成立')
{
  // 伤寒 182/208：阳明病外证 = 身热、汗自出、不恶寒反恶热；
  // 配上不大便就是阳明腑实、可议下。以前凑不齐喜冷饮/潮热/谵语/按痛，
  // 这种最典型的阳明腑实反而进不了候选，会漏方。
  const e = makeEngine()
  e.setDirect('发热', 'yes')
  e.setDirect('汗出', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  e.setDirect('气色差或面色不好', 'no')
  check('大承气汤成立(阳明外证)', e.state['大承气汤'] === 'yes', `实际=${e.state['大承气汤']}`)
}

console.log('\n[5] 虚证(气色差+喜热饮+恶寒) → 承气系均不成立(避免泻下伤身)')
{
  const e = makeEngine()
  e.setDirect('气色差或面色不好', 'yes')
  e.setDirect('恶寒', 'yes')
  e.setDirect('喜冷饮或吃冰', 'no')
  e.setDirect('便秘', 'yes')
  check('大承气不成立', e.state['大承气汤'] !== 'yes', `实际=${e.state['大承气汤']}`)
  check('小承气不成立', e.state['小承气汤'] !== 'yes', `实际=${e.state['小承气汤']}`)
}

console.log('\n[6] 猪苓汤: 大烦渴+小便难 → 成立')
{
  const e = makeEngine()
  e.setDirect('大烦渴', 'yes')
  e.setDirect('小便难', 'yes')
  check('猪苓汤成立', e.state['猪苓汤'] === 'yes', `实际=${e.state['猪苓汤']}`)
}

console.log('\n[7] 茵陈蒿汤: 身黄+小便难 → 成立')
{
  const e = makeEngine()
  e.setDirect('皮肤眼睛发黄', 'yes')
  e.setDirect('小便难', 'yes')
  check('茵陈蒿汤成立', e.state['茵陈蒿汤'] === 'yes', `实际=${e.state['茵陈蒿汤']}`)
}

console.log('\n[8] 栀子檗皮汤: 身黄+发热 → 成立')
{
  const e = makeEngine()
  e.setDirect('皮肤眼睛发黄', 'yes')
  e.setDirect('发热', 'yes')
  check('栀子檗皮汤成立', e.state['栀子檗皮汤'] === 'yes', `实际=${e.state['栀子檗皮汤']}`)
}

console.log('\n[9] 麻黄连翘赤小豆: 身黄+无汗 → 成立')
{
  const e = makeEngine()
  e.setDirect('皮肤眼睛发黄', 'yes')
  e.setDirect('无汗', 'yes')
  check('麻黄连翘赤小豆汤成立', e.state['麻黄连翘赤小豆汤'] === 'yes', `实际=${e.state['麻黄连翘赤小豆汤']}`)
}

console.log('\n[10] 吴茱萸汤: 食谷欲呕 → 成立')
{
  const e = makeEngine()
  e.setDirect('食谷欲呕', 'yes')
  e.setDirect('喜冷饮或吃冰', 'no')
  check('吴茱萸汤成立', e.state['吴茱萸汤'] === 'yes', `实际=${e.state['吴茱萸汤']}`)
}

console.log('\n[11] 麻子仁丸: 大便硬+小便数(脾约津亏) → 成立')
{
  const e = makeEngine()
  e.setDirect('便秘', 'yes')
  e.setDirect('小便数', 'yes')
  check('麻子仁丸成立', e.state['麻子仁丸'] === 'yes', `实际=${e.state['麻子仁丸']}`)
  // 脾约不看冷饮: 即使不喜冷饮(津亏非实热)仍属麻子仁丸而非承气
  const e2 = makeEngine()
  e2.setDirect('便秘', 'yes')
  e2.setDirect('小便数', 'yes')
  e2.setDirect('喜冷饮或吃冰', 'no')
  check('麻子仁丸仍成立(不喜冷饮)', e2.state['麻子仁丸'] === 'yes', `实际=${e2.state['麻子仁丸']}`)
  check('此时大承气不成立', e2.state['大承气汤'] !== 'yes', `实际=${e2.state['大承气汤']}`)
}

console.log('\n[12] 承气候选: 纯热+大便硬后, 放屁/左腹按痛被计入区别')
{
  const e = makeEngine()
  e.setDirect('喜冷饮或吃冰', 'yes')
  e.setDirect('恶寒', 'no')
  e.setDirect('便秘', 'yes')
  const asker = new Asker(e)
  const { count } = asker.leafDiscrimination()
  check('放屁被计入区别', count['放屁或转矢气'] > 0)
  check('左腹按痛被计入区别', count['左下腹(大肠)按痛'] > 0)
  console.log('   观察: 潮热依赖数=', count['潮热'], '(承气系不再以潮热判别)')
}

console.log(`\n========== 结果: ${pass} 通过, ${fail} 失败 ==========`)
process.exit(fail ? 1 : 0)
