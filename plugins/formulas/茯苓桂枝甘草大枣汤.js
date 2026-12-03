module.exports = {
  name: '茯苓桂枝甘草大枣汤',
  kind: 'formula',
  // 第65条: 发汗后其人脐下悸者，欲作奔豚，茯苓桂枝甘草大枣汤主之。
  needs: [
    ['脐下悸.yes', '奔豚.yes'],
    ['脐下悸.yes', '气上冲.yes'],
    ['脐下悸.yes', '小便难.yes']
  ],
  contraindications: ['发汗后脐下悸(水饮)', '欲作奔豚', '苓桂甘枣治水气']
}
