module.exports = {
  name: '黄连汤',
  kind: 'formula',
  // 第173条: 伤寒胸中有热，胃中有邪气，腹中痛，欲呕吐者，黄连汤主之。
  // 上热下寒(胸热腹寒)。核心=腹中痛+欲呕吐。
  needs: [
    ['腹胀满.yes', '呕逆.yes'],
    ['腹胀满.yes', '呕逆.yes', '躁烦.yes']
  ],
  contraindications: ['胸中有热胃中有寒', '腹中痛欲呕吐', '清上温下'
]
}
