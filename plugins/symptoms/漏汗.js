module.exports = {
  name: '漏汗',
  kind: 'symptom',
  trigger(text) { return ['漏汗', '汗流不止', '汗止不住', '汗一直流', '像漏水一样出汗', '汗一直往外渗', '出汗不停', '汗像漏水一样', '擦了又出'].some(k => text.includes(k)) },
  negate(text) { return ['不漏汗', '汗能止住'].some(k => text.includes(k)) },
  ask: '是不是汗止不住地往外漏，擦完又出，怎么捂都捂不住？'
}

