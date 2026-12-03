module.exports = {
  name: '通脉四逆汤',
  kind: 'formula',
  // 
  needs: [
    ['下利清谷.yes', '面赤.yes', '手足逆冷.yes', '恶寒.no'],
    ['下利.yes', '手足逆冷.yes', '汗出.yes']
  ],
  contraindications: ['下利清谷+里寒外热(面赤)+手足逆冷(真寒假热)', '回阳通脉(重用干姜附子)', '面色赤真寒假热,非实热禁用寒药', '与四逆汤区别在里寒外热面赤']
}
