module.exports = {
  name: '附子汤',
  kind: 'formula',
  // 
  needs: [
    ['体痛.yes', '手足逆冷.yes', '骨节疼烦不可屈伸.yes'],
    ['体痛.yes', '手足逆冷.yes', '喜冷饮或吃冰.no'],
    ['背部一块发冷.yes', '手足逆冷.yes', '口渴.no']
  ],
  contraindications: ['少阴身痛+手足逆冷(阳虚寒湿)', '骨节疼痛', '温阳散寒(附子人参苓术芍)', '与麻黄附子细辛区别(在无发热带表)']
}
