module.exports = {
  name: '桂枝甘草汤',
  kind: 'formula',
  // 第64条: 发汗过多，其人叉手自冒心，心下悸欲得按者，桂枝甘草汤主之。
  needs: ['心悸.yes', '总想捶打胸口.yes'],
  contraindications: ['发汗过多心阳虚、心下悸', '叉手按心欲得按', '补心阳益卫']
}

