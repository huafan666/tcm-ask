// engine/engine.js
// 三态推理引擎
//
// 状态：每个对象有 yes / no / unknown 三态
// 产生 yes 的两条路（"或"）：
//   1) 被 trigger 喂入：病人/医生点名了这个对象 → yes
//      （negate 命中 → no）
//   2) needs 全部满足：引擎按依赖算出 yes
//
// needs 语法（两层）：
//   '发热.yes'   → 对象 发热 必须为 yes
//   '发热.no'    → 对象 发热 必须为 no
//   '发热'       → 简写，等价 发热.yes
//   ['a','b']            → 单路径，路径内 AND
//   [['a','b'],['c','d']]  → 多路径 OR，每条路径内 AND
//
// 传播：当一个对象的 yes/no 变化，重新求值所有它的依赖者，直到稳定。

// 症状之间的关系约束（互补 / 互斥 / 上下位），见 data/symptom-relations.js
const { MUTEX, COMPLEMENT, SPECIALIZE, PARENT_OF } = require('../data/symptom-relations')

// 医案里极常见的阴性表述（「无汗」「没有腹泻」「不渴」「未见发热」「否认腹痛」）。
// 以前只有 negate() 里手写过的词才认得，于是「无腹泻」会把 下利 判成 yes，
// 进而误点亮葛根汤/小青龙汤这类依赖下利的方子。这里在引擎层统一兜一层否定前缀。
const NEG_CUE_END = /(否认|未见|无明显|没有|无|沒|没|未|不|非)$/
const NEG_CUE_NEAR = /(否认|未见|无明显|没有)[^，。；,.;、:：\n]{0,4}$/

function negatedBefore(text, index) {
  const w = text.slice(Math.max(0, index - 6), index)
  if (!w) return false
  if (NEG_CUE_END.test(w)) return true
  return NEG_CUE_NEAR.test(w)
}

// 从插件 trigger / negate 函数源码里抠出关键词（和 dev/lib/graph.js 的抠法一致）
const kwCache = new WeakMap()
function keywordsOf(def, which = 'trigger') {
  if (!def || typeof def[which] !== 'function') return []
  const cacheKey = which
  if (!kwCache.has(def)) kwCache.set(def, {})
  const box = kwCache.get(def)
  if (box[cacheKey]) return box[cacheKey]
  const out = []
  const src = def[which].toString()
  const m = src.match(/\[([\s\S]*?)\]/)
  if (m) for (const q of m[1].matchAll(/'([^']*)'|"([^"]*)"/g)) out.push(q[1] || q[2])
  box[cacheKey] = out
  return out
}

/**
 * negate() 命中了才算「明确没有」。
 * 但 negate 词自己也可能是被否定的：「没有汗」里的「有汗」是 无汗 的否定词，
 * 这里不能因为字面上有「有汗」就判「有汗」。所以逐次命中都过一遍否定前缀检查。
 */
function negateHit(def, text) {
  if (typeof def.negate !== 'function' || !def.negate(text)) return false
  const kws = keywordsOf(def, 'negate')
  if (!kws.length) return true
  for (const kw of kws) {
    if (!kw) continue
    let i = text.indexOf(kw)
    while (i !== -1) {
      if (!negatedBefore(text, i)) return true
      i = text.indexOf(kw, i + Math.max(1, kw.length))
    }
  }
  return kws.length === 0
}

/** trigger 命中了，但要看它是被肯定还是被否定：'positive' | 'negated' */
function polarityOf(def, text) {
  const kws = keywordsOf(def)
  const positives = []
  const negRanges = []
  for (const kw of kws) {
    if (!kw) continue
    let i = text.indexOf(kw)
    while (i !== -1) {
      const end = i + kw.length
      if (negatedBefore(text, i)) negRanges.push([i, end])
      else positives.push([i, end])
      i = text.indexOf(kw, i + Math.max(1, kw.length))
    }
  }
  // 「无气喘」里「气喘」被否定、但更短的「喘」也会命中——被否定的区间盖住的一律不算阳性
  const covered = ([s, e]) => negRanges.some(([ns, ne]) => ns <= s && e <= ne)
  if (positives.some(r => !covered(r))) return 'positive'
  if (negRanges.length) return 'negated'
  if (positives.length) return 'positive'
  return 'positive'   // 关键词没抠出来（非标准写法）→ 维持老行为
}

class Engine {
  constructor(registry) {
    this.registry = registry
    this.state = {}
    // 名字就是中文名，title 字段已废弃 —— 这里统一兜底成 name，
    // 下游（asker / session / 界面）读 def.title 时不用再判空
    for (const n of Object.keys(registry)) {
      const d = registry[n]
      if (d && !d.title) d.title = n
    }
    // 关系约束（互补 / 互斥 / 上位下位），由 data/symptom-relations.js 提供
    this.complement = COMPLEMENT || []
    this.mutex = MUTEX || []
    this.specialize = SPECIALIZE || {}
    // 下位 → 上位 的反查表，问诊器用它做「先问上位」
    this.parentOf = PARENT_OF || {}
    // dependents[name] = 依赖 name 的所有对象（含 needs 全展开）
    this.dependents = {}
    for (const name of Object.keys(registry)) {
      this.state[name] = 'unknown'
    }
    for (const name of Object.keys(registry)) {
      this.registerDeps(name)
    }
  }

  // 归一化 needs 为路径数组：'a' / ['a','b'] → [['a','b']]（单路径）；[['a','b'],['c','d']] → 原样
  normalizeNeeds(needs) {
    if (Array.isArray(needs[0])) return needs          // 已是路径数组
    return [needs]                                     // 单路径包一层
  }

  registerDeps(name) {
    const def = this.registry[name]
    if (!def || !def.needs) return
    const paths = this.normalizeNeeds(def.needs)
    for (const path of paths) {
      for (const cond of path) {
        const depName = this.splitRef(cond)[0]
        ;(this.dependents[depName] = this.dependents[depName] || new Set()).add(name)
      }
    }
  }

  /** 症状筛选组（上位节点）：只做粗筛，不参与 needs 推理 */
  isGroup(def) {
    return !!def && def.kind === 'symptom_group'
  }

  // 喂入一条病人话，返回本轮状态变化的对象名集合
  feed(utterance) {
    const changed = new Set()
    const text = String(utterance === undefined || utterance === null ? '' : utterance)
    // 先直接喂入 trigger/negate
    for (const name of Object.keys(this.registry)) {
      const def = this.registry[name]
      const group = this.isGroup(def)
      // 症状组永不被判 no：只否定了某个子类，不等于否定了整个大类
      if (!group && negateHit(def, text)) {
        this.set(name, 'no', changed)
        continue
      }
      if (typeof def.trigger !== 'function' || !def.trigger(text)) continue
      // trigger 命中还要看前面有没有「无 / 没有 / 不 / 未见 / 否认」这类否定词
      if (polarityOf(def, text) === 'negated') {
        if (!group) this.set(name, 'no', changed)
      } else {
        this.set(name, 'yes', changed)
      }
    }
    // 关系约束（互斥 / 上下位）→ 再传播 needs + 症状组汇入
    this.applyRelations(changed)
    this.propagate(changed)
    return Array.from(changed)
  }

  // 直接设置某个对象的状态（供反问选择题用：是→yes / 否→no）
  setDirect(name, val) {
    const changed = new Set()
    const def = this.registry[name]
    if (def) {
      this.set(name, val, changed)
      // 症状筛选组被**明确否定** ⇒ 它的所有子症状都不成立。
      // 这是析取否定的必然结果：¬(A∨B∨C) ⇒ ¬A ∧ ¬B ∧ ¬C，所以可以一次排除一大批。
      // 反过来「组被肯定」**不能**推出哪个子成立，因此不向下传递（只记组本身 yes）。
      if (val === 'no' && this.isGroup(def) && Array.isArray(def.children)) {
        for (const c of def.children) {
          if (this.registry[c]) this.set(c, 'no', changed)
        }
      }
    }
    // 关系约束（互斥 / 上下位）会连锁：便秘 yes → 下利 no → 鸭溏 no
    this.applyRelations(changed)
    this.propagate(changed)
    return Array.from(changed)
  }

  /**
   * 应用「症状关系约束」——用户 2026-02 提的三条规矩，落到引擎里就这两句：
   *
   *   SPECIALIZE（上位 → 下位）
   *     下位 = yes ⇒ 上位 = yes      「说了便脓血，那就是大便带血」
   *     上位 = no  ⇒ 下位全 = no     「都没有便血了，就不必再问是不是脓血」
   *
   *   MUTEX（互斥）
   *     A = yes ⇒ B = no             「便秘答是，下利就是否」
   *
   *   COMPLEMENT（互补 / 正好相反）
   *     A = yes ⇒ B = no
   *     A = no  ⇒ B = yes            「没有出汗」就是「无汗」
   *     （B 对 A 同理）
   *
   * 反复应用直到稳定，因为约束会连锁：
   *   便秘 yes → 下利 no → 久利/下利清谷/鸭溏/气利 全 no
   *
   * 注意方向：先把「下位 yes 抬上位」做完，再压「上位 no 压下来」。
   * 反过来的话，一个已经答了「便脓血 = 是」的病人，会被「便血 = 否」压成矛盾。
   */
  applyRelations(changed) {
    const mutex = this.mutex || []
    const comp = this.complement || []
    const spec = this.specialize || {}
    let guard = 0
    while (guard++ < 200) {
      let any = false

      // ① 下位成立 ⇒ 上位必然成立
      for (const parent of Object.keys(spec)) {
        if (this.state[parent] === 'yes') continue
        if (spec[parent].some(k => this.state[k] === 'yes')) {
          this.set(parent, 'yes', changed)
          any = true
        }
      }

      // ② 上位不成立 ⇒ 下位一律不成立
      for (const parent of Object.keys(spec)) {
        if (this.state[parent] !== 'no') continue
        for (const k of spec[parent]) {
          if (this.state[k] !== 'no') { this.set(k, 'no', changed); any = true }
        }
      }

      // ③ 互斥
      for (const [a, b] of mutex) {
        if (this.state[a] === 'yes' && this.state[b] !== 'no') { this.set(b, 'no', changed); any = true }
        if (this.state[b] === 'yes' && this.state[a] !== 'no') { this.set(a, 'no', changed); any = true }
      }

      // ④ 互补（正好相反）：正反两面互相定义，no 也要能翻成对面的 yes
      for (const [a, b] of comp) {
        if (this.state[a] === 'yes' && this.state[b] !== 'no') { this.set(b, 'no', changed); any = true }
        if (this.state[b] === 'yes' && this.state[a] !== 'no') { this.set(a, 'no', changed); any = true }
        if (this.state[a] === 'no' && this.state[b] !== 'yes') { this.set(b, 'yes', changed); any = true }
        if (this.state[b] === 'no' && this.state[a] !== 'yes') { this.set(a, 'yes', changed); any = true }
      }

      if (!any) break
    }
  }

  set(name, val, changed) {
    if (this.state[name] === val) return
    this.state[name] = val
    if (changed) changed.add(name)
    this.evalDependents(name, changed)
  }

  // 求值所有依赖 name 的对象
  evalDependents(name, changed, seen = new Set()) {
    const deps = this.dependents[name]
    if (!deps) return
    for (const dep of deps) {
      if (seen.has(dep)) continue
      seen.add(dep)
      const prev = this.state[dep]
      this.evalOne(dep, changed)
      // 只有当依赖者状态真的变了，才继续往下传播
      if (this.state[dep] !== prev) {
        this.evalDependents(dep, changed, seen)
      }
    }
  }

  // 求值单个 needs 对象
  evalOne(name) {
    const def = this.registry[name]
    if (!def || !def.needs || def.needs.length === 0) return
    const paths = this.normalizeNeeds(def.needs)
    // 每条路径：路径内 AND；任一路径满足 → 对象 yes
    let anyPathOk = false
    let allPathsBlocked = true          // 只有**所有**路径都被明确阻断才判 no
    for (const path of paths) {
      const results = path.map(cond => this.evalCond(cond))
      if (results.every(r => r === true)) {
        anyPathOk = true
        break
      }
      // 这条路径没成立；看它是否被某个条件明确否定
      if (!results.some(r => r === false)) allPathsBlocked = false
    }
    // 语义：needs 的多条路径是 **OR**（任一路径成立即成立）。
    // 因此必须「所有路径都被阻断」才能判 no ——
    // 只否定其中一条路径，推不出整个节点不成立（¬(A∨B) 才等价于 ¬A∧¬B）。
    // 旧实现「任一路径被阻断就判 no」是错的，会把「病人符合第1条路径、
    // 但第2条路径恰被问到并否定」的方剂/证候整块误杀。
    //
    // 三态可回退（这条也是实跑逼出来的）：
    // 中间某一步可能把某个症状暂时置成 no，稍后又被关系约束翻回来
    //（例：出汗闸门答「否」→ 先把 无汗 置 no → 麻黄汤三条路径全断 → 判 no；
    //  紧接着「互补」约束把 无汗 翻回 yes，可麻黄汤已经卡在 no 上回不来了）。
    // 所以这里必须允许 no → unknown 回退，否则节点会被一个瞬时状态永久判死。
    const next = anyPathOk ? 'yes' : (allPathsBlocked ? 'no' : 'unknown')
    if (this.state[name] !== next) this.state[name] = next
  }

  propagate(changed) {
    // 重新遍历所有 needs 对象 + 症状组汇入，直到没有变化
    let guard = 0
    while (guard++ < 1000) {
      let any = false
      for (const name of Object.keys(this.registry)) {
        const def = this.registry[name]
        if (!def.needs || def.needs.length === 0) continue
        const prev = this.state[name]
        this.evalOne(name)
        if (this.state[name] !== prev) {
          any = true
          if (changed) changed.add(name)
        }
      }
      // 症状组汇入：任一子症状为 yes ⇒ 组为 yes。
      // 子症状为 no **不影响**组——只否定了一个子类，不等于否定整个大类；
      // 组也不会因此变 no，永远只有 yes / unknown 两态。
      for (const name of Object.keys(this.registry)) {
        const def = this.registry[name]
        if (!this.isGroup(def)) continue
        if (!Array.isArray(def.children) || def.children.length === 0) continue
        if (this.state[name] === 'yes') continue
        if (def.children.some(c => this.state[c] === 'yes')) {
          this.state[name] = 'yes'
          any = true
          if (changed) changed.add(name)
        }
      }
      if (!any) break
    }
  }

  evalCond(cond) {
    const [n, want] = this.splitRef(cond)
    const s = this.state[n] || 'unknown'
    return s === want ? true : (s === 'unknown' ? 'unknown' : false)
  }

  splitRef(ref) {
    const i = ref.lastIndexOf('.')
    if (i === -1) return [ref, 'yes']
    const verb = ref.slice(i + 1)
    if (verb === 'yes' || verb === 'no') return [ref.slice(0, i), verb]
    return [ref, 'yes']
  }

  // 当前状态快照（只含 yes/no 明确项 + unknown 计数）
  snapshot() {
    const out = {}
    for (const name of Object.keys(this.state)) {
      out[name] = this.state[name]
    }
    return out
  }

  // 收集所有成立(yes)对象的禁忌，返回并集（去重）
  contraindications() {
    const set = new Set()
    for (const name of Object.keys(this.registry)) {
      if (this.state[name] !== 'yes') continue
      const c = this.registry[name].contraindications
      if (Array.isArray(c)) c.forEach(x => set.add(x))
      else if (typeof c === 'string') set.add(c)
    }
    return Array.from(set)
  }

  reset() {
    for (const name of Object.keys(this.state)) this.state[name] = 'unknown'
  }
}

module.exports = { Engine }
