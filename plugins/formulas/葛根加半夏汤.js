module.exports = {
  name: '葛根加半夏汤',
  kind: 'formula',
  // 第33条: 太阳与阳明合病，不下利但呕者，葛根加半夏汤主之。
  needs: [
    ['呕逆.yes', '下利.no']
  ],
  contraindications: ['太阳阳明合病但呕、不下利者主之', '和胃降逆止呕']
}

