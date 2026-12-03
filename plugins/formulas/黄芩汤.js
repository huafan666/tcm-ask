module.exports = {
  name: '黄芩汤',
  kind: 'formula',
  // 第172条: 太阳与少阳合病，自下利者，与黄芩汤。
  needs: [
    ['下利.yes', '胸胁苦满.yes', '恶寒.no', '下利清谷.no'],
    ['下利.yes', '恶寒.no', '下利清谷.no']
  ],
  contraindications: ['太阳少阳合病自下利', '清热止利']
}
