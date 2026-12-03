module.exports = {
  name: '太阳中风',
  kind: 'summary',
  needs: [
    ['太阳之为病.yes', '发热.yes', '汗出.yes'],
    ['发热.yes', '汗出.yes', '恶风.yes']
  ]
}
