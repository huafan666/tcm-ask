module.exports = {
  name: '栀子厚朴汤',
  kind: 'formula',
  // 第79条: 伤寒下后，心烦腹满，卧起不安者，栀子厚朴汤主之。
  needs: [
    ['虚烦不得眠.yes', '腹胀满.yes', '恶寒.no'],
    ['躁烦.yes', '腹胀满.yes', '恶寒.no']
  ],
  contraindications: ['下后心烦腹满、卧起不安', '清热除烦、行气除满', '得吐者止后服']
}
